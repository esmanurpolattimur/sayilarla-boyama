/** Bölge çıkarma: bağlı bileşenler, sınırlar, uzaklık dönüşümü. */

export interface Labels {
  labels: Int32Array;
  n: number;
}

/**
 * Aynı renkli 4-komşuluklu bağlı bileşenler. Kimlikler, bileşenin satır sırasında
 * ilk görülen pikseline göre 0'dan verilir.
 */
export function components(cmap: Uint8Array, w: number, h: number): Labels {
  const N = w * h;
  const prov = new Int32Array(N);
  const parent: number[] = [];
  const find = (a: number): number => {
    while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
    return a;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = cmap[i];
      const left = x > 0 && cmap[i - 1] === c;
      const up = y > 0 && cmap[i - w] === c;
      if (left && up) {
        const a = find(prov[i - 1]), b = find(prov[i - w]);
        prov[i] = a;
        if (a !== b) { if (a < b) parent[b] = a; else parent[a] = b; }
      } else if (left) prov[i] = prov[i - 1];
      else if (up) prov[i] = prov[i - w];
      else { prov[i] = parent.length; parent.push(parent.length); }
    }
  }
  const final = new Int32Array(parent.length).fill(-1);
  let n = 0;
  const labels = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const r = find(prov[i]);
    if (final[r] < 0) final[r] = n++;
    labels[i] = final[r];
  }
  return { labels, n };
}

/** 4-komşularından biri farklı kimlikte olan pikseller. */
export function boundaryMask(labels: Int32Array | Uint16Array, w: number, h: number): Uint8Array {
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const l = labels[i];
      if (x + 1 < w && labels[i + 1] !== l) { b[i] = 1; b[i + 1] = 1; }
      if (y + 1 < h && labels[i + w] !== l) { b[i] = 1; b[i + w] = 1; }
    }
  }
  return b;
}

/** 1B kare uzaklık dönüşümü (Felzenszwalb & Huttenlocher). */
function dt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    if (f[q] === Infinity) continue;
    if (f[v[k]] === Infinity) { v[k] = q; continue; }
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  if (f[v[0]] === Infinity) { for (let q = 0; q < n; q++) d[q] = Infinity; return; }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) ** 2 + f[v[k]];
  }
}

/**
 * Her pikselin en yakın sınır pikseline Öklid uzaklığı. Görselin dışı da sınır sayılır
 * (kenardaki iç piksel 1 uzaklıktadır). Sınır piksellerinde 0.
 */
export function distanceToBoundary(labels: Int32Array | Uint16Array, w: number, h: number, bmask?: Uint8Array): Float32Array {
  const b = bmask ?? boundaryMask(labels, w, h);
  const W = w + 2, H = h + 2;
  const g = new Float64Array(W * H);
  // sütunlar
  const m = Math.max(W, H);
  const f = new Float64Array(m), d = new Float64Array(m), z = new Float64Array(m + 1);
  const v = new Int32Array(m);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      const inside = x > 0 && y > 0 && x < W - 1 && y < H - 1;
      f[y] = !inside || b[(y - 1) * w + (x - 1)] ? 0 : Infinity;
    }
    dt1d(f, H, d, v, z);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y];
  }
  const out = new Float32Array(w * h);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    dt1d(f, W, d, v, z);
    for (let x = 1; x < W - 1; x++) out[(y - 1) * w + (x - 1)] = Math.sqrt(d[x]);
  }
  return out;
}

/** Her bölgede en büyük değer ve onun düz indeksi (eşitlikte en küçük indeks). */
export function regionMax(labels: Int32Array | Uint16Array, values: Float32Array, n: number): { max: Float32Array; pos: Int32Array } {
  const max = new Float32Array(n).fill(-Infinity);
  const pos = new Int32Array(n).fill(-1);
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if (values[i] > max[l]) { max[l] = values[i]; pos[l] = i; }
  }
  return { max, pos };
}

export function regionAreas(labels: Int32Array | Uint16Array, n: number): Int32Array {
  const a = new Int32Array(n);
  for (let i = 0; i < labels.length; i++) a[labels[i]]++;
  return a;
}

/**
 * Komşu bölge çiftlerini ve ortak sınır uzunluklarını sayar. only[a] verilirse yalnızca
 * a tarafı seçili olan (a, b) yönleri sayılır. cb(a, b, uzunluk) her yön için çağrılır.
 */
export function forEachNeighborPair(
  labels: Int32Array | Uint16Array,
  w: number,
  h: number,
  n: number,
  only: Uint8Array | null,
  cb: (a: number, b: number, len: number) => void,
): void {
  const counts = new Map<number, number>();
  const inc = (a: number, b: number) => {
    if (only && !only[a]) return;
    const key = a * n + b;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const l = labels[i];
      if (x + 1 < w) {
        const r = labels[i + 1];
        if (r !== l) { inc(l, r); inc(r, l); }
      }
      if (y + 1 < h) {
        const r = labels[i + w];
        if (r !== l) { inc(l, r); inc(r, l); }
      }
    }
  }
  for (const [key, len] of counts) cb(Math.floor(key / n), key % n, len);
}
