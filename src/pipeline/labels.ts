/** Sembol konumları, sembol boyları, kontrol noktaları ve sınır kutuları. */
import type { RegionInfo } from "../engine/page";
import { mulberry32, sampleIndices } from "./rng";

export const MAX_SAMPLES = 64;
/** Kontrol noktası sınırdan en az bu kadar px uzakta (aradaki boşluk). */
export const SAMPLE_CLEARANCE = 2;

export function regionInfos(
  labels: Uint16Array,
  w: number,
  h: number,
  n: number,
  regionColor: Uint8Array,
  dist: Float32Array,
): RegionInfo[] {
  const N = w * h;
  const area = new Int32Array(n);
  const x0 = new Int32Array(n).fill(w), y0 = new Int32Array(n).fill(h);
  const x1 = new Int32Array(n), y1 = new Int32Array(n);
  const rad = new Float32Array(n).fill(-1);
  const lpos = new Int32Array(n);
  const elig = new Int32Array(n); // uygun nokta sayısı
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const l = labels[i];
      area[l]++;
      if (x < x0[l]) x0[l] = x;
      if (x > x1[l]) x1[l] = x;
      if (y < y0[l]) y0[l] = y;
      if (y > y1[l]) y1[l] = y;
      // 9. sembol: uzaklık dönüşümünün en yüksek olduğu ilk piksel
      if (dist[i] > rad[l]) { rad[l] = dist[i]; lpos[l] = i; }
      if (dist[i] >= SAMPLE_CLEARANCE + 1) elig[l]++;
    }
  }
  // uygun noktaları bölgeye göre grupla (satır sırası korunur)
  const start = new Int32Array(n + 1);
  for (let r = 0; r < n; r++) start[r + 1] = start[r] + elig[r];
  const fillPos = start.slice(0, n);
  const pts = new Int32Array(start[n]);
  for (let i = 0; i < N; i++) if (dist[i] >= SAMPLE_CLEARANCE + 1) pts[fillPos[labels[i]]++] = i;

  const out: RegionInfo[] = new Array(n);
  for (let r = 0; r < n; r++) {
    const lx = lpos[r] % w, ly = Math.floor(lpos[r] / w);
    const size = Math.round(Math.min(Math.max(rad[r] * 1.1, 5), 64));
    const cnt = elig[r];
    let samples: [number, number][];
    if (cnt === 0) samples = [[lx, ly]];
    else {
      const pick = cnt <= MAX_SAMPLES ? sampleIndices(cnt, cnt, Math.random) : sampleIndices(cnt, MAX_SAMPLES, mulberry32(r + 1));
      samples = Array.from(pick, (k) => {
        const p = pts[start[r] + k];
        return [p % w, Math.floor(p / w)] as [number, number];
      });
    }
    out[r] = {
      id: r,
      color: regionColor[r],
      area: area[r],
      bbox: [x0[r], y0[r], x1[r], y1[r]],
      label: { x: lx, y: ly, size },
      samples,
    };
  }
  return out;
}
