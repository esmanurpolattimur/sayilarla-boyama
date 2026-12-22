import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { decodeRegionBytes, type PageJson } from "../src/engine/page";

export function loadRealPage(id: string): { json: PageJson; map: Uint16Array } {
  const dir = join(__dirname, "..", "public", "pages", id);
  const json = JSON.parse(readFileSync(join(dir, "page.json"), "utf-8")) as PageJson;
  const raw = gunzipSync(readFileSync(join(dir, "regions.bin")));
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  return { json, map: decodeRegionBytes(ab as ArrayBuffer, json.width, json.height) };
}

/** Deterministik sahte rastgele sayı üreteci. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function hash(data: Uint8ClampedArray): string {
  let h1 = 0x811c9dc5;
  let h2 = 0;
  for (let i = 0; i < data.length; i++) {
    h1 = Math.imul(h1 ^ data[i], 16777619);
    h2 = (h2 + data[i] * (i % 251)) >>> 0;
  }
  return `${(h1 >>> 0).toString(16)}-${h2.toString(16)}`;
}
