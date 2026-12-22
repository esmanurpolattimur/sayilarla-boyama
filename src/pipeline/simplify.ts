/** Küçük ve ince bölgeleri komşularına katma. */
import { components, distanceToBoundary, forEachNeighborPair, regionAreas, regionMax, type Labels } from "./regions";

export const MIN_RADIUS = 4;

export interface MergeResult extends Labels {
  cmap: Uint8Array;
  /** labels için uzaklık dönüşümü (sınıra uzaklık) */
  dist: Float32Array;
}

/**
 * min-area altındaki ya da iç çember yarıçapı MIN_RADIUS'tan küçük bölgeleri, en uzun ortak
 * sınıra sahip komşunun rengine boyar. Değişiklik kalmayana dek tekrarlar.
 * Döngü olmasın diye bölge yalnızca küçük olmayan ya da kendinden büyük komşuya katılır;
 * zincirler köke izlenir.
 */
export function mergeSmall(
  cmapIn: Uint8Array,
  w: number,
  h: number,
  minArea: number,
  log: (s: string) => void = () => {},
  minRadius = MIN_RADIUS,
): MergeResult {
  const cmap = cmapIn.slice();
  for (let it = 0; it < 200; it++) {
    const { labels, n } = components(cmap, w, h);
    const area = regionAreas(labels, n);
    const dist = distanceToBoundary(labels, w, h);
    const { max: radius } = regionMax(labels, dist, n);
    const small = new Uint8Array(n);
    let nSmall = 0;
    for (let r = 0; r < n; r++) if (area[r] < minArea || radius[r] < minRadius) { small[r] = 1; nSmall++; }
    if (nSmall === 0 || n === 1) return { cmap, labels, n, dist };
    // her küçük bölge için en uzun sınırlı komşu (eşitlikte küçük kimlik)
    const best = new Int32Array(n).fill(-1);
    const bestLen = new Int32Array(n);
    forEachNeighborPair(labels, w, h, n, small, (a, b, len) => {
      if (len > bestLen[a] || (len === bestLen[a] && b < best[a])) { best[a] = b; bestLen[a] = len; }
    });
    const regionColor = new Uint8Array(n);
    for (let i = 0; i < labels.length; i++) regionColor[labels[i]] = cmap[i];
    const target = new Int32Array(n);
    for (let r = 0; r < n; r++) {
      target[r] = r;
      const b = best[r];
      if (!small[r] || b < 0) continue;
      const bigger = area[b] > area[r] || (area[b] === area[r] && b > r);
      if (!small[b] || bigger) target[r] = b;
    }
    for (let k = 0; k < 64; k++) {
      let moved = false;
      for (let r = 0; r < n; r++) {
        const t = target[target[r]];
        if (t !== target[r]) { target[r] = t; moved = true; }
      }
      if (!moved) break;
    }
    const newColor = new Uint8Array(n);
    let changed = 0;
    for (let r = 0; r < n; r++) {
      newColor[r] = regionColor[target[r]];
      if (newColor[r] !== regionColor[r]) changed++;
    }
    log(`  tur ${it + 1}: ${n} bölge, ${nSmall} küçük, ${changed} yeniden renklendi`);
    if (changed === 0) return { cmap, labels, n, dist };
    for (let i = 0; i < cmap.length; i++) cmap[i] = newColor[labels[i]];
  }
  throw new Error("küçük bölge birleştirme yakınsamadı");
}
