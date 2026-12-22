/**
 * Boya katmanının CPU'daki kopyası (RGBA, premultiply edilmemiş).
 * Okuma işlemleri (ilerleme, geri alma karoları, damlalık) buradan yapılır;
 * böylece GPU'dan her seferinde geri okuma gerekmez.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Surface {
  readonly data: Uint8ClampedArray;
  constructor(
    readonly width: number,
    readonly height: number,
    data?: Uint8ClampedArray,
  ) {
    this.data = data ?? new Uint8ClampedArray(width * height * 4);
  }

  clear(): void {
    this.data.fill(0);
  }

  /** Dikdörtgeni kopyalar (yeni dizi). */
  read(r: Rect): Uint8ClampedArray {
    const out = new Uint8ClampedArray(r.w * r.h * 4);
    for (let y = 0; y < r.h; y++) {
      const src = ((r.y + y) * this.width + r.x) * 4;
      out.set(this.data.subarray(src, src + r.w * 4), y * r.w * 4);
    }
    return out;
  }

  write(r: Rect, src: Uint8ClampedArray): void {
    for (let y = 0; y < r.h; y++) {
      const dst = ((r.y + y) * this.width + r.x) * 4;
      this.data.set(src.subarray(y * r.w * 4, (y + 1) * r.w * 4), dst);
    }
  }

  pixel(x: number, y: number): [number, number, number, number] {
    const i = (y * this.width + x) * 4;
    const d = this.data;
    return [d[i], d[i + 1], d[i + 2], d[i + 3]];
  }
}

export function clipRect(r: Rect, width: number, height: number): Rect | null {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(width, Math.ceil(r.x + r.w));
  const y1 = Math.min(height, Math.ceil(r.y + r.h));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export function intersects(r: Rect, bbox: [number, number, number, number]): boolean {
  return bbox[0] < r.x + r.w && bbox[2] >= r.x && bbox[1] < r.y + r.h && bbox[3] >= r.y;
}
