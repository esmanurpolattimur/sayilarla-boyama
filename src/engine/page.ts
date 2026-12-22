/** Sayfa paketi tipleri ve yükleme. */
import { getUserPage, isUserPageId } from "../storage/db";

export interface PaletteEntry {
  symbol: string;
  hex: string;
}

export interface RegionInfo {
  id: number;
  color: number;
  area: number;
  bbox: [number, number, number, number]; // x0, y0, x1, y1 (dahil)
  label: { x: number; y: number; size: number };
  samples: [number, number][];
}

export interface PageJson {
  version: number;
  id: string;
  title: string;
  width: number;
  height: number;
  palette: PaletteEntry[];
  regions: RegionInfo[];
}

export interface PageIndexEntry {
  id: string;
  title: string;
  colors: number;
  regions: number;
  totalArea: number;
}

export interface LoadedPage {
  json: PageJson;
  regionMap: Uint16Array;
  lines: HTMLImageElement | ImageBitmap;
  rgb: [number, number, number][];
}

export const SUPPORTED_PAGE_VERSION = 1;

export class PageError extends Error {}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Açık renklerde koyu, koyu renklerde beyaz yazı. */
export function textColorFor(hex: string): string {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.32 ? "#2A2A2A" : "#FFFFFF";
}

const base = () => new URL("./pages/", document.baseURI).href;

export async function fetchIndex(): Promise<PageIndexEntry[]> {
  const res = await fetch(base() + "index.json", { cache: "no-cache" }).catch(() => null);
  if (!res || !res.ok) {
    // çevrimdışıysa önbellekten
    const cached = await caches?.match?.(base() + "index.json");
    if (!cached) throw new PageError("Sayfa listesi yüklenemedi.");
    return (await cached.json()).pages;
  }
  return (await res.json()).pages;
}

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const ds = new DecompressionStream("gzip");
  const stream = new Blob([buf]).stream().pipeThrough(ds);
  return new Response(stream).arrayBuffer();
}

export function decodeRegionBytes(raw: ArrayBuffer, width: number, height: number): Uint16Array {
  if (raw.byteLength !== width * height * 2) {
    throw new PageError(`regions.bin boyutu hatalı (${raw.byteLength} bayt)`);
  }
  const view = new DataView(raw);
  const out = new Uint16Array(width * height);
  // little-endian olarak oku (platformdan bağımsız)
  for (let i = 0; i < out.length; i++) out[i] = view.getUint16(i * 2, true);
  return out;
}

async function decodeRegionsBuffer(bin: ArrayBuffer, json: PageJson): Promise<Uint16Array> {
  // Sunucu gzip'i Content-Encoding ile zaten açmış olabilir: sihirli baytlara bak.
  const head = new Uint8Array(bin, 0, 2);
  const raw = head[0] === 0x1f && head[1] === 0x8b ? await gunzip(bin) : bin;
  return decodeRegionBytes(raw, json.width, json.height);
}

/** Kullanıcının fotoğrafından üretilmiş sayfa (IndexedDB). */
async function loadUserPage(id: string): Promise<LoadedPage> {
  const rec = await getUserPage(id).catch(() => undefined);
  if (!rec) throw new PageError("Sayfa bulunamadı.");
  const json = rec.page;
  if (json.version !== SUPPORTED_PAGE_VERSION) throw new PageError(`Sayfa sürümü desteklenmiyor (${json.version}).`);
  try {
    const [regionMap, lines] = await Promise.all([rec.regions.arrayBuffer().then((b) => decodeRegionsBuffer(b, json)), createImageBitmap(rec.lines)]);
    return { json, regionMap, lines, rgb: json.palette.map((p) => hexToRgb(p.hex)) };
  } catch (e) {
    if (e instanceof PageError) throw e;
    throw new PageError("Sayfa verisi bozuk.");
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new PageError("Çizgi görseli yüklenemedi."));
    img.src = url;
  });
}

export async function loadPage(id: string): Promise<LoadedPage> {
  if (isUserPageId(id)) return loadUserPage(id);
  const dir = base() + encodeURIComponent(id) + "/";
  const jres = await fetch(dir + "page.json");
  if (!jres.ok) throw new PageError("Sayfa bulunamadı.");
  const json = (await jres.json()) as PageJson;
  if (json.version !== SUPPORTED_PAGE_VERSION) {
    throw new PageError(`Sayfa sürümü desteklenmiyor (${json.version}).`);
  }
  const [bin, lines] = await Promise.all([
    fetch(dir + "regions.bin").then((r) => {
      if (!r.ok) throw new PageError("Bölge haritası yüklenemedi.");
      return r.arrayBuffer();
    }),
    loadImage(dir + "lines.png"),
  ]);
  const regionMap = await decodeRegionsBuffer(bin, json);
  // Açılan sayfayı çevrimdışı için önbelleğe al (SW henüz denetimde değilse de).
  if (typeof caches !== "undefined" && import.meta.env.PROD) {
    const files = ["page.json", "regions.bin", "lines.png", "thumb.png"].map((f) => dir + f);
    void caches
      .open("pages-v1")
      .then(async (c) => {
        for (const f of files) if (!(await c.match(f))) await c.add(f);
      })
      .catch(() => {});
  }
  return { json, regionMap, lines, rgb: json.palette.map((p) => hexToRgb(p.hex)) };
}
