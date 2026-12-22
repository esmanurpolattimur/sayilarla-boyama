/** Görüntü süzgeçleri: kenarı koruyan yumuşatma, CLAHE, çoğunluk süzgeci. */
import { labToRgb, rgbToLabInto } from "./color";

/** 3 kanallı (RGB) görüntü, satır satır. */
export interface RgbImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** reflect101 kenar indeksi */
function reflect(i: number, n: number): number {
  if (n === 1) return 0;
  while (i < 0 || i >= n) i = i < 0 ? -i : 2 * n - 2 - i;
  return i;
}

/**
 * Bilateral süzgeç (OpenCV ile aynı tanım: dairesel pencere, renk uzaklığı = kanal farklarının toplamı).
 * d = 2 * radius + 1.
 */
export function bilateral(img: RgbImage, radius: number, sigmaColor: number, sigmaSpace: number): RgbImage {
  const { width: w, height: h, data } = img;
  const pw = w + 2 * radius;
  const ph = h + 2 * radius;
  // kenarları yansıtılmış kopya
  const pad = new Uint8Array(pw * ph * 3);
  for (let y = 0; y < ph; y++) {
    const sy = reflect(y - radius, h);
    for (let x = 0; x < pw; x++) {
      const sx = reflect(x - radius, w);
      const s = (sy * w + sx) * 3;
      const d = (y * pw + x) * 3;
      pad[d] = data[s];
      pad[d + 1] = data[s + 1];
      pad[d + 2] = data[s + 2];
    }
  }
  const offs: number[] = [];
  const sw: number[] = [];
  const cs = -0.5 / (sigmaSpace * sigmaSpace);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const r2 = dx * dx + dy * dy;
      if (r2 > radius * radius) continue;
      offs.push((dy * pw + dx) * 3);
      sw.push(Math.exp(r2 * cs));
    }
  }
  const nOff = offs.length;
  const offArr = Int32Array.from(offs);
  const swArr = Float32Array.from(sw);
  const cw = new Float32Array(256 * 3);
  const cc = -0.5 / (sigmaColor * sigmaColor);
  for (let i = 0; i < cw.length; i++) cw[i] = Math.exp(i * i * cc);
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    let c = ((y + radius) * pw + radius) * 3;
    let o = y * w * 3;
    for (let x = 0; x < w; x++, c += 3, o += 3) {
      const r0 = pad[c], g0 = pad[c + 1], b0 = pad[c + 2];
      let sr = 0, sg = 0, sb = 0, ws = 0;
      for (let k = 0; k < nOff; k++) {
        const p = c + offArr[k];
        const r = pad[p], g = pad[p + 1], b = pad[p + 2];
        const diff = (r > r0 ? r - r0 : r0 - r) + (g > g0 ? g - g0 : g0 - g) + (b > b0 ? b - b0 : b0 - b);
        const wt = swArr[k] * cw[diff];
        sr += r * wt;
        sg += g * wt;
        sb += b * wt;
        ws += wt;
      }
      out[o] = Math.round(sr / ws);
      out[o + 1] = Math.round(sg / ws);
      out[o + 2] = Math.round(sb / ws);
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Işık dengeleme: Lab uzayında yalnızca L kanalına CLAHE (OpenCV tanımı: 8x8 karo, clipLimit).
 * a ve b kanalları değişmez, renk tonu korunur.
 */
export function claheL(img: RgbImage, clipLimit = 1.5, tiles = 8): RgbImage {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const lab = new Float32Array(n * 3);
  const L8 = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    rgbToLabInto(data[i * 3], data[i * 3 + 1], data[i * 3 + 2], lab, i * 3);
    L8[i] = Math.max(0, Math.min(255, Math.round((lab[i * 3] * 255) / 100)));
  }
  const tw = Math.ceil(w / tiles);
  const th = Math.ceil(h / tiles);
  const luts = new Uint8Array(tiles * tiles * 256);
  const hist = new Int32Array(256);
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      hist.fill(0);
      const x0 = tx * tw, y0 = ty * th;
      const x1 = Math.min(w, x0 + tw), y1 = Math.min(h, y0 + th);
      let area = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { hist[L8[y * w + x]]++; area++; }
      const lut = luts.subarray((ty * tiles + tx) * 256, (ty * tiles + tx + 1) * 256);
      if (area === 0) { for (let v = 0; v < 256; v++) lut[v] = v; continue; }
      const clip = Math.max(1, Math.floor((clipLimit * area) / 256));
      let excess = 0;
      for (let v = 0; v < 256; v++) if (hist[v] > clip) { excess += hist[v] - clip; hist[v] = clip; }
      const add = Math.floor(excess / 256);
      let rem = excess - add * 256;
      for (let v = 0; v < 256; v++) hist[v] += add;
      if (rem > 0) {
        const step = Math.max(1, Math.floor(256 / rem));
        for (let v = 0; v < 256 && rem > 0; v += step) { hist[v]++; rem--; }
      }
      let sum = 0;
      const scale = 255 / area;
      for (let v = 0; v < 256; v++) { sum += hist[v]; lut[v] = Math.min(255, Math.round(sum * scale)); }
    }
  }
  const out = new Uint8Array(n * 3);
  for (let y = 0; y < h; y++) {
    const gy = y / th - 0.5;
    const ty0 = Math.max(0, Math.min(tiles - 1, Math.floor(gy)));
    const ty1 = Math.min(tiles - 1, ty0 + 1);
    const fy = Math.max(0, Math.min(1, gy - ty0));
    for (let x = 0; x < w; x++) {
      const gx = x / tw - 0.5;
      const tx0 = Math.max(0, Math.min(tiles - 1, Math.floor(gx)));
      const tx1 = Math.min(tiles - 1, tx0 + 1);
      const fx = Math.max(0, Math.min(1, gx - tx0));
      const i = y * w + x;
      const v = L8[i];
      const a = luts[(ty0 * tiles + tx0) * 256 + v];
      const b = luts[(ty0 * tiles + tx1) * 256 + v];
      const c = luts[(ty1 * tiles + tx0) * 256 + v];
      const d = luts[(ty1 * tiles + tx1) * 256 + v];
      const nv = (1 - fy) * ((1 - fx) * a + fx * b) + fy * ((1 - fx) * c + fx * d);
      const [r, g, bb] = labToRgb((nv * 100) / 255, lab[i * 3 + 1], lab[i * 3 + 2]);
      out[i * 3] = r;
      out[i * 3 + 1] = g;
      out[i * 3 + 2] = bb;
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Çoğunluk süzgeci: her piksel, size x size penceresinde en sık görülen rengi alır.
 * Eşitlikte pikselin kendi rengi, o da değilse küçük indeks kazanır. k: renk sayısı.
 */
export function majority(cmap: Uint8Array, w: number, h: number, k: number, size = 7): Uint8Array {
  const r = size >> 1;
  const out = new Uint8Array(w * h);
  const cnt = new Int32Array(k);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    cnt.fill(0);
    // ilk pencere
    for (let x = 0; x <= Math.min(w - 1, r); x++) for (let yy = y0; yy <= y1; yy++) cnt[cmap[yy * w + x]]++;
    for (let x = 0; x < w; x++) {
      if (x > 0) {
        const add = x + r, del = x - r - 1;
        if (add < w) for (let yy = y0; yy <= y1; yy++) cnt[cmap[yy * w + add]]++;
        if (del >= 0) for (let yy = y0; yy <= y1; yy++) cnt[cmap[yy * w + del]]--;
      }
      const own = cmap[y * w + x];
      let best = own, bc = cnt[own];
      // pencerenin yarısından fazlası zaten kendi rengiyse başka renk kazanamaz
      const win = (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1) * (y1 - y0 + 1);
      if (bc * 2 <= win) for (let c = 0; c < k; c++) if (cnt[c] > bc) { bc = cnt[c]; best = c; }
      out[y * w + x] = best;
    }
  }
  return out;
}

/** En yakın komşuyla yeniden boyutlandırma (renk indeksi haritası için). */
export function resizeNearest(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array {
  const out = new Uint8Array(dw * dh);
  const xs = new Int32Array(dw);
  for (let x = 0; x < dw; x++) xs[x] = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / dw));
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / dh));
    const row = sy * sw;
    const o = y * dw;
    for (let x = 0; x < dw; x++) out[o + x] = src[row + xs[x]];
  }
  return out;
}

/**
 * Kenarı koruyan güçlü yumuşatma: domain transform, özyinelemeli süzgeç (Gastal & Oliveira 2011).
 * Süresi yarıçaptan bağımsızdır (satır/sütun başına ileri-geri geçiş). sigmaS: uzamsal (px),
 * sigmaR: renk aralığı (0-1 ölçeğinde). Fotoğraflarda kullanılır.
 */
export function domainTransform(img: RgbImage, sigmaS: number, sigmaR: number, iterations = 3): RgbImage {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const f = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) f[i] = data[i] / 255;
  const ratio = sigmaS / sigmaR;
  // türevler özgün görselden bir kez hesaplanır
  const dx = new Float32Array(n); // x ile x-1 arası
  const dy = new Float32Array(n); // y ile y-1 arası
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x > 0) {
        const p = i * 3, q = (i - 1) * 3;
        dx[i] = 1 + ratio * (Math.abs(f[p] - f[q]) + Math.abs(f[p + 1] - f[q + 1]) + Math.abs(f[p + 2] - f[q + 2]));
      }
      if (y > 0) {
        const p = i * 3, q = (i - w) * 3;
        dy[i] = 1 + ratio * (Math.abs(f[p] - f[q]) + Math.abs(f[p + 1] - f[q + 1]) + Math.abs(f[p + 2] - f[q + 2]));
      }
    }
  }
  const vx = new Float32Array(n), vy = new Float32Array(n);
  for (let it = 0; it < iterations; it++) {
    const sigmaH = (sigmaS * Math.sqrt(3) * 2 ** (iterations - it - 1)) / Math.sqrt(4 ** iterations - 1);
    const a = Math.exp(-Math.SQRT2 / sigmaH);
    for (let i = 0; i < n; i++) {
      vx[i] = a ** dx[i];
      vy[i] = a ** dy[i];
    }
    // yatay
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 1; x < w; x++) {
        const i = row + x, v = vx[i], p = i * 3, q = p - 3;
        f[p] += v * (f[q] - f[p]); f[p + 1] += v * (f[q + 1] - f[p + 1]); f[p + 2] += v * (f[q + 2] - f[p + 2]);
      }
      for (let x = w - 2; x >= 0; x--) {
        const i = row + x, v = vx[i + 1], p = i * 3, q = p + 3;
        f[p] += v * (f[q] - f[p]); f[p + 1] += v * (f[q + 1] - f[p + 1]); f[p + 2] += v * (f[q + 2] - f[p + 2]);
      }
    }
    // dikey (satır satır ilerleyerek, bellek dostu)
    for (let y = 1; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x, v = vy[i], p = i * 3, q = p - w * 3;
        f[p] += v * (f[q] - f[p]); f[p + 1] += v * (f[q + 1] - f[p + 1]); f[p + 2] += v * (f[q + 2] - f[p + 2]);
      }
    }
    for (let y = h - 2; y >= 0; y--) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x, v = vy[i + w], p = i * 3, q = p + w * 3;
        f[p] += v * (f[q] - f[p]); f[p + 1] += v * (f[q + 1] - f[p + 1]); f[p + 2] += v * (f[q + 2] - f[p + 2]);
      }
    }
  }
  const out = new Uint8Array(n * 3);
  for (let i = 0; i < n * 3; i++) out[i] = Math.max(0, Math.min(255, Math.round(f[i] * 255)));
  return { width: w, height: h, data: out };
}
