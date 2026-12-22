/**
 * Sayfa üretim çekirdeği: görsel -> sayfa paketi. DOM ve Node'dan bağımsızdır; komut satırı
 * (tools/make-page.ts) ve Web Worker (pipeline/worker.ts) aynı kodu çağırır.
 */
import type { PageJson } from "../engine/page";
import { bilateral, claheL, majority, resizeNearest, type RgbImage } from "./filters";
import { regionInfos } from "./labels";
import { renderLines } from "./outline";
import { MAX_REGIONS, rgbHex, sortPalette, SYMBOLS } from "./pack";
import { mergeCloseColors, quantize } from "./quantize";
import { boundaryMask, components, distanceToBoundary } from "./regions";
import { mergeSmall } from "./simplify";

export type { RgbImage } from "./filters";

export interface PhotoOptions {
  /** Ayrıntı 0-100: düşükse yumuşatma güçlü, bölgeler iri. */
  detail: number;
  /** Çıktı boyutu; girdi (çalışma kopyası) daha küçükse kimlik haritası büyütülür. */
  outWidth: number;
  outHeight: number;
  /** Bölge sayısı üst sınırı; aşılırsa min. alan 1,3 ile çarpılır (en fazla 8 kez). */
  maxRegions?: number;
}

export interface BuildOptions {
  id: string;
  title: string;
  colors: number;
  /** Çıktı pikseli cinsinden en küçük bölge alanı. */
  minArea: number;
  photo?: PhotoOptions;
  seed?: number;
  sampleCount?: number;
  nInit?: number;
  log?: (s: string) => void;
  progress?: (fraction: number, stage: string) => void;
}

export interface BuildResult {
  page: PageJson;
  labels: Uint16Array;
  /** saydam zeminli RGBA kontur */
  lines: Uint8ClampedArray;
  /** fotoğrafta kullanılan son min. alan (çıktı pikseli) */
  minArea: number;
}

/** Fotoğraflarda yumuşatma şiddeti: ayrıntı kaydırıcısına ve çözünürlüğe bağlı. */
export function photoSmoothing(detail: number, longSide: number): { iterations: number; radius: number; sigmaColor: number; sigmaSpace: number } {
  const s = 1 - Math.min(100, Math.max(0, detail)) / 100;
  const k = longSide / 1697;
  const radius = Math.max(2, Math.round((4 + 4 * s) * k));
  return { iterations: 2 + Math.round(2 * s), radius, sigmaColor: 22 + 30 * s, sigmaSpace: Math.max(1.5, radius * 0.8) };
}

/** Bir renk haritasından son paketi kurar (adım 7-12). means: her renk indeksinin RGB değeri. */
export function finalize(cmap: Uint8Array, w: number, h: number, means: ([number, number, number] | null)[], id: string, title: string): Omit<BuildResult, "minArea"> {
  const usedSet = new Set<number>();
  for (let i = 0; i < cmap.length; i++) usedSet.add(cmap[i]);
  const used = [...usedSet].sort((a, b) => a - b);
  if (used.length > SYMBOLS.length) throw new Error(`${used.length} renk var, en fazla ${SYMBOLS.length} desteklenir`);
  const usedRgb = used.map((c): [number, number, number] => means[c] ?? [128, 128, 128]);
  const order = sortPalette(usedRgb).map((i) => used[i]);
  const remap = new Uint8Array(256);
  order.forEach((old, nw) => (remap[old] = nw));
  const cm = new Uint8Array(cmap.length);
  for (let i = 0; i < cmap.length; i++) cm[i] = remap[cmap[i]];
  const palette = order.map((c, i) => ({ symbol: SYMBOLS[i], hex: rgbHex(means[c] ?? [128, 128, 128]) }));

  const { labels: l32, n } = components(cm, w, h);
  if (n > MAX_REGIONS) throw new Error(`bölge sayısı ${n} > ${MAX_REGIONS}`);
  const labels = Uint16Array.from(l32);
  const regionColor = new Uint8Array(n);
  for (let i = 0; i < labels.length; i++) regionColor[labels[i]] = cm[i];
  const bmask = boundaryMask(labels, w, h);
  const dist = distanceToBoundary(labels, w, h, bmask);
  const regions = regionInfos(labels, w, h, n, regionColor, dist);
  const page: PageJson = { version: 1, id, title, width: w, height: h, palette, regions };
  return { page, labels, lines: renderLines(labels, w, h, bmask) };
}

/** Her rengin, o renge atanmış piksellerin ortalaması. */
function colorMeans(cmap: Uint8Array, img: RgbImage, k: number): ([number, number, number] | null)[] {
  const s = new Float64Array(k * 3);
  const c = new Float64Array(k);
  const d = img.data;
  for (let i = 0; i < cmap.length; i++) {
    const j = cmap[i];
    s[j * 3] += d[i * 3]; s[j * 3 + 1] += d[i * 3 + 1]; s[j * 3 + 2] += d[i * 3 + 2];
    c[j]++;
  }
  return Array.from({ length: k }, (_, j) =>
    c[j] ? ([Math.round(s[j * 3] / c[j]), Math.round(s[j * 3 + 1] / c[j]), Math.round(s[j * 3 + 2] / c[j])] as [number, number, number]) : null,
  );
}

export function buildPage(img: RgbImage, opts: BuildOptions): BuildResult {
  const log = opts.log ?? (() => {});
  const prog = opts.progress ?? (() => {});
  const { width: w, height: h } = img;
  const photo = opts.photo;

  let sm: RgbImage;
  if (photo) {
    prog(0.02, "Işık dengeleniyor");
    const eq = claheL(img);
    const sp = photoSmoothing(photo.detail, Math.max(w, h));
    sm = eq;
    for (let i = 0; i < sp.iterations; i++) {
      prog(0.05 + (0.35 * i) / sp.iterations, "Yumuşatılıyor");
      sm = bilateral(sm, sp.radius, sp.sigmaColor, sp.sigmaSpace);
    }
  } else {
    prog(0.02, "Yumuşatılıyor");
    log("yumuşatma...");
    sm = bilateral(img, 4, 40, 7);
  }
  prog(0.4, "Renkler çıkarılıyor");
  log(`K-means (${opts.colors} renk)...`);
  let q = quantize(sm, {
    colors: opts.colors,
    seed: opts.seed ?? 0,
    sampleCount: opts.sampleCount,
    nInit: opts.nInit,
    saturationWeight: !!photo,
  });
  q = mergeCloseColors(q);
  log(`  yakın renkler birleşti: ${q.k} renk`);

  prog(0.55, "Bölgeler sadeleştiriliyor");
  log("küçük bölgeler birleştiriliyor...");
  const outW = photo?.outWidth ?? w;
  const outH = photo?.outHeight ?? h;
  const scale2 = (Math.max(outW, outH) / Math.max(w, h)) ** 2;
  let minArea = opts.minArea;
  let merged = mergeSmall(q.cmap, w, h, Math.max(1, Math.round(minArea / scale2)), log);
  if (photo?.maxRegions) {
    for (let t = 0; t < 8 && merged.n > photo.maxRegions; t++) {
      minArea *= 1.3;
      log(`  ${merged.n} bölge > ${photo.maxRegions}: min. alan ${Math.round(minArea)}`);
      merged = mergeSmall(merged.cmap, w, h, Math.max(1, Math.round(minArea / scale2)), log);
    }
  }
  const means = colorMeans(merged.cmap, sm, q.k);
  let cmap = merged.cmap;
  if (outW !== w || outH !== h) {
    prog(0.7, "Tam boya getiriliyor");
    cmap = resizeNearest(cmap, w, h, outW, outH);
    cmap = majority(cmap, outW, outH, q.k, 7);
    cmap = majority(cmap, outW, outH, q.k, 7);
    prog(0.8, "Bölgeler sadeleştiriliyor");
    cmap = mergeSmall(cmap, outW, outH, Math.round(minArea), log).cmap;
  }
  prog(0.9, "Semboller yerleştiriliyor");
  const res = finalize(cmap, outW, outH, means, opts.id, opts.title);
  prog(1, "Hazır");
  return { ...res, minArea: Math.round(minArea) };
}
