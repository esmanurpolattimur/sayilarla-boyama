/** Bölüm 4 kabul kriterleri: sayfa üretim çekirdeği (src/pipeline) ve komut satırı aracı. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { decodeRegionBytes, type PageJson } from "../src/engine/page";
import { buildPage, type RgbImage } from "../src/pipeline/build";
import { rgbToLab } from "../src/pipeline/color";
import { SAMPLE_CLEARANCE } from "../src/pipeline/labels";
import { PAGE_H, PAGE_W, regionBytes, SYMBOLS } from "../src/pipeline/pack";
import { mergeCloseColors } from "../src/pipeline/quantize";
import { distanceToBoundary, forEachNeighborPair, regionMax } from "../src/pipeline/regions";
import { MIN_RADIUS } from "../src/pipeline/simplify";
import { encodeRegions, main } from "../tools/make-page";
import { rng } from "./helpers";

const ROOT = join(__dirname, "..");
const PAGES = join(ROOT, "public", "pages");
const MIN_AREA = 180;

/** Düz renkli şekiller + birkaç piksellik gürültü lekeleri + ince çizgi. */
function synthetic(seed = 3, w = 300, h = 424): RgbImage {
  const R = rng(seed);
  const ri = (a: number, b: number) => a + Math.floor(R() * (b - a));
  const data = new Uint8Array(w * h * 3);
  const set = (x: number, y: number, c: number[]) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    data.set(c, (y * w + x) * 3);
  };
  for (let i = 0; i < w * h; i++) data.set([240, 240, 245], i * 3);
  const cols = [[220, 40, 50], [40, 120, 200], [250, 200, 40], [60, 170, 80], [120, 60, 160], [30, 30, 35]];
  for (let i = 0; i < 14; i++) {
    const x = ri(0, w - 40), y = ri(0, h - 40), s = ri(20, 90), c = cols[i % cols.length];
    if (i % 2) {
      const rx = s / 2, ry = (s * 0.7) / 2, cx = x + rx, cy = y + ry;
      for (let yy = Math.floor(y); yy <= y + s * 0.7; yy++)
        for (let xx = x; xx <= x + s; xx++) if (((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1) set(xx, yy, c);
    } else {
      for (let yy = y; yy <= y + s; yy++) for (let xx = x; xx <= x + s * 0.6; xx++) set(xx, yy, c);
    }
  }
  for (let k = 0; k < 40; k++) {
    const x = ri(0, w - 3), y = ri(0, h - 3), c = cols[ri(0, cols.length)];
    set(x, y, c); set(x + 1, y, c); set(x, y + 1, c); set(x + 1, y + 1, c);
  }
  for (let y = 200; y < 203; y++) for (let x = 10; x < 290; x++) set(x, y, [30, 30, 35]);
  return { width: w, height: h, data };
}

function checkPackage(page: PageJson, labels: Uint16Array, minArea: number): void {
  const { width: w, height: h } = page;
  expect(labels.length).toBe(w * h);
  const n = page.regions.length;
  const area = new Int32Array(n);
  let maxId = 0;
  for (let i = 0; i < labels.length; i++) { area[labels[i]]++; if (labels[i] > maxId) maxId = labels[i]; }
  expect(maxId).toBe(n - 1);
  const dist = distanceToBoundary(labels, w, h);
  for (const r of page.regions) {
    expect(r.area).toBe(area[r.id]);
    expect(r.area, `bölge ${r.id} min-area altında`).toBeGreaterThanOrEqual(minArea);
    const L = r.label;
    expect(labels[L.y * w + L.x], `bölge ${r.id} sembolü dışarıda`).toBe(r.id);
    expect(L.size).toBeGreaterThanOrEqual(5);
    expect(L.size).toBeLessThanOrEqual(64);
    expect(r.samples.length).toBeGreaterThanOrEqual(1);
    expect(r.samples.length).toBeLessThanOrEqual(64);
    const onlyLabel = r.samples.length === 1 && r.samples[0][0] === L.x && r.samples[0][1] === L.y;
    for (const [x, y] of r.samples) {
      expect(labels[y * w + x], `bölge ${r.id} kontrol noktası dışarıda`).toBe(r.id);
      if (!onlyLabel) expect(dist[y * w + x]).toBeGreaterThanOrEqual(SAMPLE_CLEARANCE);
    }
    const [x0, y0, x1, y1] = r.bbox;
    let cnt = 0, mx0 = w, my0 = h, mx1 = -1, my1 = -1;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (labels[y * w + x] === r.id) {
          cnt++;
          mx0 = Math.min(mx0, x); my0 = Math.min(my0, y); mx1 = Math.max(mx1, x); my1 = Math.max(my1, y);
        }
    expect(cnt).toBe(r.area);
    expect([mx0, my0, mx1, my1]).toEqual(r.bbox);
    expect(r.color).toBeGreaterThanOrEqual(0);
    expect(r.color).toBeLessThan(page.palette.length);
  }
  // komşu bölgeler farklı renkte (aynı renkliler birleşmiş olmalı)
  let sameColorNeighbors = 0;
  forEachNeighborPair(labels, w, h, n, null, (a, b) => {
    if (page.regions[a].color === page.regions[b].color) sameColorNeighbors++;
  });
  expect(sameColorNeighbors).toBe(0);
  expect(page.palette.map((p) => p.symbol)).toEqual(SYMBOLS.slice(0, page.palette.length));
}

function loadPackage(dir: string): { page: PageJson; labels: Uint16Array } {
  const page = JSON.parse(readFileSync(join(dir, "page.json"), "utf-8")) as PageJson;
  const raw = gunzipSync(readFileSync(join(dir, "regions.bin")));
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  return { page, labels: decodeRegionBytes(ab, page.width, page.height) };
}

const synth = buildPage(synthetic(), { id: "test", title: "Test", colors: 6, minArea: MIN_AREA });

describe("sayfa üretim çekirdeği", () => {
  it("37 sembol, g/i/q/0 yok", () => {
    expect(SYMBOLS.length).toBe(37);
    for (const bad of ["g", "i", "q", "0"]) expect(SYMBOLS).not.toContain(bad);
  });

  it("sentetik paket geçerli (sembol/kontrol noktası kendi bölgesinde, min-area)", () => {
    checkPackage(synth.page, synth.labels, MIN_AREA);
  });

  it("ince bölge kalmıyor", () => {
    const { width: w, height: h } = synth.page;
    const { max } = regionMax(synth.labels, distanceToBoundary(synth.labels, w, h), synth.page.regions.length);
    expect(Math.min(...max)).toBeGreaterThanOrEqual(MIN_RADIUS);
  });

  it("deterministik (bellekte)", () => {
    const a = buildPage(synthetic(5), { id: "t", title: "T", colors: 6, minArea: MIN_AREA });
    const b = buildPage(synthetic(5), { id: "t", title: "T", colors: 6, minArea: MIN_AREA });
    expect(JSON.stringify(a.page)).toBe(JSON.stringify(b.page));
    expect(Buffer.from(a.labels.buffer).equals(Buffer.from(b.labels.buffer))).toBe(true);
  });

  it("regions.bin gidiş-dönüş ve bayt bayt aynı", () => {
    const data = encodeRegions(synth.labels);
    const raw = gunzipSync(data);
    const back = decodeRegionBytes(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, synth.page.width, synth.page.height);
    expect(Array.from(back)).toEqual(Array.from(synth.labels));
    expect(data.equals(encodeRegions(synth.labels))).toBe(true);
    expect(regionBytes(Uint16Array.of(0x1234))).toEqual(Uint8Array.of(0x34, 0x12));
  });

  it("yakın renkler (ΔE2000 < 4) birleşiyor", () => {
    const labs = [[200, 50, 50], [201, 51, 50], [20, 20, 200]].map(([r, g, b]) => rgbToLab(r, g, b));
    const q = mergeCloseColors({ cmap: Uint8Array.of(0, 1, 2), centers: Float64Array.from(labs.flat()), k: 3 });
    expect(q.k).toBe(2);
    expect(q.cmap[0]).toBe(q.cmap[1]);
    expect(q.cmap[0]).not.toBe(q.cmap[2]);
  });
});

describe("komut satırı", () => {
  const tmp = mkdtempSync(join(tmpdir(), "make-page-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const src = join(ROOT, "tools", "art", "out", "kolay-deniz-feneri.png");

  it.skipIf(!existsSync(src))("tam boyutta iki çalıştırmada page.json ve regions.bin aynı", async () => {
    const dirs: string[] = [];
    for (let k = 0; k < 2; k++) {
      dirs.push(await main([src, "--id", "x", "--title", "X", "--colors", "12", "--min-area", "180", "--out", join(tmp, `run${k}`)], () => {}));
    }
    for (const f of ["page.json", "regions.bin"]) {
      expect(readFileSync(join(dirs[0], f)).equals(readFileSync(join(dirs[1], f))), f).toBe(true);
    }
    const { page, labels } = loadPackage(dirs[0]);
    checkPackage(page, labels, MIN_AREA);
  }, 120_000);
});

describe("örnek sayfalar", () => {
  const index = JSON.parse(readFileSync(join(PAGES, "index.json"), "utf-8")).pages as { id: string; colors: number }[];

  it("kolay (12), orta (24) ve zor (37 renk) sayfa var", () => {
    const colors = new Set(index.map((p) => p.colors));
    for (const c of [12, 24, 37]) expect(colors.has(c), `${c} renkli sayfa`).toBe(true);
  });

  for (const entry of index) {
    it(`${entry.id}: paket geçerli`, () => {
      const { page, labels } = loadPackage(join(PAGES, entry.id));
      expect([page.width, page.height]).toEqual([PAGE_W, PAGE_H]);
      expect(page.palette.length).toBe(entry.colors);
      checkPackage(page, labels, MIN_AREA);
      expect(existsSync(join(PAGES, entry.id, "lines.png"))).toBe(true);
      expect(existsSync(join(PAGES, entry.id, "thumb.png"))).toBe(true);
    });
  }
});

describe("kayıt imzası", () => {
  it("bölge yapısı değişince imza değişir, aynı sayfada aynı kalır", async () => {
    const { pageSignature } = await import("../src/storage/db");
    const a = pageSignature(synth.page);
    expect(pageSignature(JSON.parse(JSON.stringify(synth.page)))).toBe(a);
    const other = buildPage(synthetic(5), { id: "test", title: "Test", colors: 6, minArea: MIN_AREA });
    expect(pageSignature(other.page)).not.toBe(a);
  });
});

/** Fotoğrafa benzer girdi: yumuşak gradyan + gürültü + birkaç şekil. */
function photoLike(seed = 11, w = 300, h = 424): RgbImage {
  const R = rng(seed);
  const img = synthetic(seed, w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v = img.data[p + c] * 0.7 + (x / w) * 50 + (y / h) * 30 * c + (R() - 0.5) * 40;
        img.data[p + c] = Math.max(0, Math.min(255, Math.round(v)));
      }
    }
  return img;
}

describe("fotoğraftan sayfa (bölüm 4A)", () => {
  const opts = (detail: number, maxRegions: number) => ({
    id: "foto",
    title: "Foto",
    colors: 12,
    minArea: 400,
    photo: { detail, outWidth: 600, outHeight: 848, maxRegions, fullLong: 848 },
    sampleCount: 20000,
    nInit: 2,
  });

  it("paket bölüm 4'teki denetimlerin aynısını geçer (tam boya büyütme + çoğunluk süzgeci dahil)", () => {
    const res = buildPage(photoLike(), opts(50, 300));
    expect([res.page.width, res.page.height]).toEqual([600, 848]);
    checkPackage(res.page, res.labels, res.minArea);
    const { max } = regionMax(res.labels, distanceToBoundary(res.labels, 600, 848), res.page.regions.length);
    expect(Math.min(...max)).toBeGreaterThanOrEqual(MIN_RADIUS);
  });

  it("deterministik", () => {
    const a = buildPage(photoLike(4), opts(30, 300));
    const b = buildPage(photoLike(4), opts(30, 300));
    expect(JSON.stringify(a.page)).toBe(JSON.stringify(b.page));
  });

  it("bölge sayısı üst sınırı aşılırsa min. alan büyür (en fazla 8 kez)", () => {
    const free = buildPage(photoLike(), opts(100, 100000));
    const limited = buildPage(photoLike(), opts(100, 20));
    expect(limited.minArea).toBeGreaterThan(free.minArea);
    expect(limited.minArea).toBeLessThanOrEqual(Math.ceil(400 * 1.3 ** 8));
    expect(limited.page.regions.length).toBeLessThanOrEqual(free.page.regions.length);
  });

  it("zorluk tablosu ve çıktı boyutları", async () => {
    const { DIFFICULTIES, OUT_SIZES, scaledSize } = await import("../src/pipeline/photo");
    expect(DIFFICULTIES.map((d) => [d.colors, d.minArea, d.maxRegions])).toEqual([[12, 1500, 300], [24, 600, 800], [37, 250, 1500]]);
    expect(OUT_SIZES.landscape).toEqual([3394, 2400]);
    expect(scaledSize("portrait", 1697)).toEqual([1200, 1697]);
    expect(scaledSize("square", 600)).toEqual([600, 600]);
  });
});
