/**
 * Bölge doldurma: renk karşılaştırmalı flood fill yerine hazır kimlik haritası.
 * Bölgenin bbox'ı taranır, kimliği eşleşen pikseller boyanır. Sızıntı olamaz.
 */
import type { RegionInfo } from "./page";
import type { Rect, Surface } from "./surface";

export function regionAt(map: Uint16Array, width: number, height: number, x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi >= width || yi >= height) return -1;
  return map[yi * width + xi];
}

export function regionRect(r: RegionInfo): Rect {
  const [x0, y0, x1, y1] = r.bbox;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Bölgeyi yüzeyde verilen renkle doldurur. Etkilenen dikdörtgeni döndürür. */
export function fillRegion(
  surface: Surface,
  map: Uint16Array,
  region: RegionInfo,
  rgba: [number, number, number, number],
): Rect {
  const rect = regionRect(region);
  const { width } = surface;
  const d = surface.data;
  const id = region.id;
  const [r, g, b, a] = rgba;
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    let mi = y * width + rect.x;
    const end = mi + rect.w;
    for (; mi < end; mi++) {
      if (map[mi] === id) {
        const p = mi * 4;
        d[p] = r;
        d[p + 1] = g;
        d[p + 2] = b;
        d[p + 3] = a;
      }
    }
  }
  return rect;
}

/** Bölgenin bbox boyutunda alfa maskesi (RGBA, maske içi opak beyaz). */
export function regionMask(map: Uint16Array, width: number, region: RegionInfo): { rect: Rect; data: Uint8ClampedArray } {
  const rect = regionRect(region);
  const data = new Uint8ClampedArray(rect.w * rect.h * 4);
  for (let y = 0; y < rect.h; y++) {
    const row = (rect.y + y) * width + rect.x;
    for (let x = 0; x < rect.w; x++) {
      if (map[row + x] === region.id) {
        const p = (y * rect.w + x) * 4;
        data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 255;
      }
    }
  }
  return { rect, data };
}
