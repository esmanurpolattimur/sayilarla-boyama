/** CIELAB uzayında K-means ile renk indirme ve yakın renkleri birleştirme. */
import { deltaE2000, lch, rgbToLabInto } from "./color";
import type { RgbImage } from "./filters";
import { mulberry32, sampleIndices } from "./rng";

export interface QuantizeOptions {
  colors: number;
  seed?: number;
  sampleCount?: number;
  nInit?: number;
  maxIter?: number;
  /** Doygun renklere örneklemede daha yüksek ağırlık (fotoğraflar için). Atamada kullanılmaz. */
  saturationWeight?: boolean;
}

export interface Quantized {
  /** renk indeksi haritası */
  cmap: Uint8Array;
  /** Lab merkezleri, k x 3 */
  centers: Float64Array;
  k: number;
}

function kmeansOnce(
  pts: Float32Array,
  wts: Float32Array,
  n: number,
  k: number,
  rand: () => number,
  maxIter: number,
  tol: number,
): { centers: Float64Array; inertia: number } {
  const centers = new Float64Array(k * 3);
  // k-means++ (ağırlıklı)
  const d2 = new Float64Array(n);
  let tot = 0;
  for (let i = 0; i < n; i++) tot += wts[i];
  let r = rand() * tot;
  let first = 0;
  for (; first < n - 1; first++) { r -= wts[first]; if (r <= 0) break; }
  centers[0] = pts[first * 3]; centers[1] = pts[first * 3 + 1]; centers[2] = pts[first * 3 + 2];
  for (let i = 0; i < n; i++) {
    const a = pts[i * 3] - centers[0], b = pts[i * 3 + 1] - centers[1], c = pts[i * 3 + 2] - centers[2];
    d2[i] = a * a + b * b + c * c;
  }
  for (let j = 1; j < k; j++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += d2[i] * wts[i];
    let pick = n - 1;
    if (s > 0) {
      let t = rand() * s;
      for (let i = 0; i < n; i++) { t -= d2[i] * wts[i]; if (t <= 0) { pick = i; break; } }
    } else pick = Math.floor(rand() * n);
    centers[j * 3] = pts[pick * 3]; centers[j * 3 + 1] = pts[pick * 3 + 1]; centers[j * 3 + 2] = pts[pick * 3 + 2];
    for (let i = 0; i < n; i++) {
      const a = pts[i * 3] - centers[j * 3], b = pts[i * 3 + 1] - centers[j * 3 + 1], c = pts[i * 3 + 2] - centers[j * 3 + 2];
      const dd = a * a + b * b + c * c;
      if (dd < d2[i]) d2[i] = dd;
    }
  }
  const assign = new Int32Array(n);
  const sums = new Float64Array(k * 3);
  const ws = new Float64Array(k);
  let inertia = 0;
  for (let it = 0; it < maxIter; it++) {
    sums.fill(0); ws.fill(0); inertia = 0;
    for (let i = 0; i < n; i++) {
      const L = pts[i * 3], A = pts[i * 3 + 1], B = pts[i * 3 + 2];
      let best = 0, bd = Infinity;
      for (let j = 0; j < k; j++) {
        const a = L - centers[j * 3], b = A - centers[j * 3 + 1], c = B - centers[j * 3 + 2];
        const dd = a * a + b * b + c * c;
        if (dd < bd) { bd = dd; best = j; }
      }
      assign[i] = best;
      const w = wts[i];
      inertia += bd * w;
      sums[best * 3] += L * w; sums[best * 3 + 1] += A * w; sums[best * 3 + 2] += B * w;
      ws[best] += w;
    }
    let shift = 0;
    for (let j = 0; j < k; j++) {
      if (ws[j] === 0) continue; // boş küme yerinde kalır
      for (let c = 0; c < 3; c++) {
        const v = sums[j * 3 + c] / ws[j];
        shift += (v - centers[j * 3 + c]) ** 2;
        centers[j * 3 + c] = v;
      }
    }
    if (shift <= tol) break;
  }
  return { centers, inertia };
}

export function quantize(img: RgbImage, opts: QuantizeOptions): Quantized {
  const { width: w, height: h, data } = img;
  const N = w * h;
  const seed = opts.seed ?? 0;
  const rand = mulberry32(seed);
  const idx = sampleIndices(N, opts.sampleCount ?? 120_000, rand);
  const n = idx.length;
  const pts = new Float32Array(n * 3);
  const wts = new Float32Array(n);
  const uniq = new Set<number>();
  for (let s = 0; s < n; s++) {
    const p = idx[s] * 3;
    rgbToLabInto(data[p], data[p + 1], data[p + 2], pts, s * 3);
    uniq.add((data[p] << 16) | (data[p + 1] << 8) | data[p + 2]);
    if (opts.saturationWeight) {
      const [C] = lch(pts[s * 3 + 1], pts[s * 3 + 2]);
      wts[s] = 1 + Math.min(C, 80) / 20; // gri: 1, çok doygun: 5
    } else wts[s] = 1;
  }
  const k = Math.max(1, Math.min(opts.colors, uniq.size));
  // tol: sklearn gibi verinin ortalama varyansına göre
  const mean = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) mean[c] += pts[i * 3 + c] / n;
  let v = 0;
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) v += (pts[i * 3 + c] - mean[c]) ** 2 / n;
  const tol = 1e-4 * (v / 3) * k;
  let best: Float64Array | null = null;
  let bestI = Infinity;
  for (let r = 0; r < (opts.nInit ?? 4); r++) {
    const res = kmeansOnce(pts, wts, n, k, rand, opts.maxIter ?? 300, tol);
    if (res.inertia < bestI) { bestI = res.inertia; best = res.centers; }
  }
  const centers = best!;
  // tüm pikselleri en yakın merkeze ata (ağırlıksız)
  const cmap = new Uint8Array(N);
  const lab = new Float64Array(3);
  let lastKey = -1, lastC = 0;
  for (let i = 0; i < N; i++) {
    const p = i * 3;
    const key = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2];
    if (key === lastKey) { cmap[i] = lastC; continue; }
    rgbToLabInto(data[p], data[p + 1], data[p + 2], lab, 0);
    let bj = 0, bd = Infinity;
    for (let j = 0; j < k; j++) {
      const a = lab[0] - centers[j * 3], b = lab[1] - centers[j * 3 + 1], c = lab[2] - centers[j * 3 + 2];
      const dd = a * a + b * b + c * c;
      if (dd < bd) { bd = dd; bj = j; }
    }
    cmap[i] = bj;
    lastKey = key; lastC = bj;
  }
  return { cmap, centers, k };
}

/** ΔE2000 < threshold olan renkleri birleştirir (kalabalık olan kalır). Kullanılmayan renkler atılır. */
export function mergeCloseColors(q: Quantized, threshold = 4): Quantized {
  const { cmap, centers, k } = q;
  const counts = new Int32Array(k);
  for (let i = 0; i < cmap.length; i++) counts[cmap[i]]++;
  const parent = Array.from({ length: k }, (_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
    return a;
  };
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const de = deltaE2000(centers[i * 3], centers[i * 3 + 1], centers[i * 3 + 2], centers[j * 3], centers[j * 3 + 1], centers[j * 3 + 2]);
      if (de < threshold) {
        const a = find(i), b = find(j);
        if (a !== b) {
          if (counts[a] >= counts[b]) parent[b] = a;
          else parent[a] = b;
        }
      }
    }
  }
  const roots = [...new Set(Array.from({ length: k }, (_, i) => i).filter((i) => counts[i] > 0).map(find))].sort((a, b) => a - b);
  const remap = new Uint8Array(k);
  for (let i = 0; i < k; i++) remap[i] = counts[i] > 0 ? roots.indexOf(find(i)) : 0;
  const out = new Uint8Array(cmap.length);
  for (let i = 0; i < cmap.length; i++) out[i] = remap[cmap[i]];
  const nc = new Float64Array(roots.length * 3);
  roots.forEach((r, i) => { nc[i * 3] = centers[r * 3]; nc[i * 3 + 1] = centers[r * 3 + 1]; nc[i * 3 + 2] = centers[r * 3 + 2]; });
  return { cmap: out, centers: nc, k: roots.length };
}
