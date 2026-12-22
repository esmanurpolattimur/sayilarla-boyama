/** Kontur: bölge kimliğinin değiştiği sınırlar, yumuşatılmış kenarlı, saydam zeminli RGBA. */
import { boundaryMask } from "./regions";

export const LINE_RGB = [0x2a, 0x2a, 0x2a] as const;

export function renderLines(labels: Int32Array | Uint16Array, w: number, h: number, bmask?: Uint8Array): Uint8ClampedArray {
  const b = bmask ?? boundaryMask(labels, w, h);
  // Gauss (sigma 0.6, 7x7) yalnızca sınır piksellerinden yayılır: sınır seyrek olduğundan tüm
  // görsele evrişimden çok daha hızlıdır (görsel dışı sıfır kabul edilir).
  const sigma = 0.6;
  const r = 3;
  const k: number[] = [];
  let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); ks += v; }
  for (let i = 0; i < k.length; i++) k[i] /= ks;
  const soft = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!b[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        const ky = k[dy + r];
        const row = yy * w;
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) soft[row + xx] += ky * k[dx + r];
        }
      }
    }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const s = soft[p];
      const a = Math.min(1, Math.max(b[p] * 0.85, s * 1.6));
      out[p * 4] = LINE_RGB[0];
      out[p * 4 + 1] = LINE_RGB[1];
      out[p * 4 + 2] = LINE_RGB[2];
      out[p * 4 + 3] = Math.round(a * 255);
    }
  }
  return out;
}
