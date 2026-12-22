/** Kontur: bölge kimliğinin değiştiği sınırlar, yumuşatılmış kenarlı, saydam zeminli RGBA. */
import { boundaryMask } from "./regions";

export const LINE_RGB = [0x2a, 0x2a, 0x2a] as const;

export function renderLines(labels: Int32Array | Uint16Array, w: number, h: number, bmask?: Uint8Array): Uint8ClampedArray {
  const b = bmask ?? boundaryMask(labels, w, h);
  // ayrılabilir Gauss (sigma 0.6)
  const sigma = 0.6;
  const r = 3;
  const k: number[] = [];
  let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); ks += v; }
  for (let i = 0; i < k.length; i++) k[i] /= ks;
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        let xx = x + i;
        xx = xx < 0 ? -xx : xx >= w ? 2 * w - 2 - xx : xx; // reflect101
        s += b[y * w + xx] * k[i + r];
      }
      tmp[y * w + x] = s;
    }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        let yy = y + i;
        yy = yy < 0 ? -yy : yy >= h ? 2 * h - 2 - yy : yy;
        s += tmp[yy * w + x] * k[i + r];
      }
      const p = y * w + x;
      const a = Math.min(1, Math.max(b[p] * 0.85, s * 1.6));
      out[p * 4] = LINE_RGB[0];
      out[p * 4 + 1] = LINE_RGB[1];
      out[p * 4 + 2] = LINE_RGB[2];
      out[p * 4 + 3] = Math.round(a * 255);
    }
  }
  return out;
}
