/** Palet sıralama, sembol dağıtma ve sayfa paketinin (page.json + kimlik haritası) oluşturulması. */
import type { PageIndexEntry, PageJson } from "../engine/page";
import { hex2, lch, rgbToLab } from "./color";

export const SYMBOLS = [..."123456789abcdefhjkl", ..."mnoprstuvwxyz", "β", "δ", "θ", "λ", "φ"];
export const MAX_REGIONS = 65535;
export const PAGE_W = 2400;
export const PAGE_H = 3394;

type Key = [number, number, number];

/**
 * Bölüm 3 akışı:
 * 1. sıra: beyaz, açık maviler, koyu mavi, mor, pembe, bordo, kırmızılar, turuncular, sarı-turuncu
 * 2. sıra: toprak tonu, yeşiller, petrol, koyu kahve, siyaha yakınlar/griler, lacivertler, soluk mor, ten
 */
export function colorSortKey(L: number, a: number, b: number): Key {
  const [C, h] = lch(a, b);
  const rot = (((h - 200) % 360) + 360) % 360; // mavi başa, sarı sona
  if (L > 90 && C < 12) return [0, -L, 0]; // beyazlar
  const isBlue = h >= 205 && h < 300;
  const isRed = h < 35 || h >= 330;
  if (C < 10 || (L < 22 && !isRed)) {
    if (isBlue && C >= 10) return [6, -L, rot]; // lacivertler
    if (h >= 20 && h < 100 && C >= 10) return [4, -L, rot]; // koyu kahve
    return [5, -L, rot]; // siyaha yakınlar, griler
  }
  if (L > 70 && C < 32 && !isBlue) return [7, (((h - 250) % 360) + 360) % 360, -L]; // soluk mor, ten, açık bej
  if (h >= 35 && h < 100 && C < 45) return [2, -L, rot]; // toprak tonları
  if (h >= 100 && h < 205) return [3, h, -L]; // yeşiller -> petrol
  if (isBlue) return [1, 0, -L]; // açıktan koyuya maviler
  return [1, rot, -L]; // mor, pembe, bordo, kırmızı, turuncu, sarı
}

/** RGB renklerin bölüm 3'e göre sırası (indeks listesi). */
export function sortPalette(rgb: [number, number, number][]): number[] {
  const keys = rgb.map((c, i) => ({ k: colorSortKey(...rgbToLab(c[0], c[1], c[2])), i }));
  keys.sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1] || x.k[2] - y.k[2] || x.i - y.i);
  return keys.map((x) => x.i);
}

export function rgbHex([r, g, b]: [number, number, number]): string {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
}

/** Kimlik haritası -> little-endian Uint16 baytları (gzip'siz). */
export function regionBytes(labels: Uint16Array): Uint8Array {
  const out = new Uint8Array(labels.length * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < labels.length; i++) dv.setUint16(i * 2, labels[i], true);
  return out;
}

/** Renkli sonuç + çizgiler (küçük resim ve önizleme için) RGBA. */
export function renderColored(page: PageJson, labels: Uint16Array, lines: Uint8ClampedArray | null): Uint8ClampedArray {
  const pal = page.palette.map((p) => [1, 3, 5].map((o) => parseInt(p.hex.slice(o, o + 2), 16)));
  const rc = page.regions.map((r) => pal[r.color]);
  const out = new Uint8ClampedArray(labels.length * 4);
  for (let i = 0; i < labels.length; i++) {
    const c = rc[labels[i]];
    let r = c[0], g = c[1], b = c[2];
    if (lines) {
      const a = lines[i * 4 + 3] / 255;
      r = r * (1 - a) + lines[i * 4] * a;
      g = g * (1 - a) + lines[i * 4 + 1] * a;
      b = b * (1 - a) + lines[i * 4 + 2] * a;
    }
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = 255;
  }
  return out;
}

export function indexEntry(page: PageJson): PageIndexEntry {
  return {
    id: page.id,
    title: page.title,
    colors: page.palette.length,
    regions: page.regions.length,
    totalArea: page.regions.reduce((s, r) => s + r.area, 0),
  };
}

/** index.json listesine sayfayı ekler/günceller; renk sayısı, sonra kimliğe göre sıralar. */
export function updateIndex(pages: PageIndexEntry[], page: PageJson): PageIndexEntry[] {
  const out = pages.filter((p) => p.id !== page.id).concat(indexEntry(page));
  out.sort((a, b) => a.colors - b.colors || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}
