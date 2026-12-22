/**
 * İlerleme: bölge, kontrol noktalarının en az %95'i hedef renkteyse tamamdır
 * (kanal başına en fazla 6 fark, alfa en az 250). Yüzde alana göre hesaplanır.
 */
import type { PageJson } from "./page";
import { hexToRgb } from "./page";
import { intersects, type Rect, type Surface } from "./surface";

export const CHANNEL_TOL = 6;
export const MIN_ALPHA = 250;
export const REQUIRED = 0.95;

export class Progress {
  readonly complete: Uint8Array;
  readonly totalArea: number;
  completeArea = 0;
  private rgb: [number, number, number][];
  /** Renk başına kalan (tamamlanmamış) bölge sayısı. */
  readonly remainingByColor: Int32Array;

  constructor(
    private page: PageJson,
    private surface: Surface,
  ) {
    this.complete = new Uint8Array(page.regions.length);
    this.rgb = page.palette.map((p) => hexToRgb(p.hex));
    this.totalArea = page.regions.reduce((s, r) => s + r.area, 0);
    this.remainingByColor = new Int32Array(page.palette.length);
    for (const r of page.regions) this.remainingByColor[r.color]++;
  }

  checkRegion(id: number): boolean {
    const r = this.page.regions[id];
    const [tr, tg, tb] = this.rgb[r.color];
    const d = this.surface.data;
    const w = this.surface.width;
    let ok = 0;
    for (const [x, y] of r.samples) {
      const i = (y * w + x) * 4;
      if (
        d[i + 3] >= MIN_ALPHA &&
        Math.abs(d[i] - tr) <= CHANNEL_TOL &&
        Math.abs(d[i + 1] - tg) <= CHANNEL_TOL &&
        Math.abs(d[i + 2] - tb) <= CHANNEL_TOL
      ) {
        ok++;
      }
    }
    return ok >= Math.ceil(r.samples.length * REQUIRED);
  }

  private set(id: number, done: boolean): boolean {
    const was = this.complete[id] === 1;
    if (was === done) return false;
    const r = this.page.regions[id];
    this.complete[id] = done ? 1 : 0;
    this.completeArea += done ? r.area : -r.area;
    this.remainingByColor[r.color] += done ? -1 : 1;
    return true;
  }

  /** Yalnızca dikdörtgenle kesişen bölgeleri denetler. Durumu değişen bölgeleri döndürür. */
  updateRects(rects: Rect[]): { completed: number[]; reverted: number[] } {
    const completed: number[] = [];
    const reverted: number[] = [];
    for (const r of this.page.regions) {
      if (!rects.some((rc) => intersects(rc, r.bbox))) continue;
      const done = this.checkRegion(r.id);
      if (this.set(r.id, done)) (done ? completed : reverted).push(r.id);
    }
    return { completed, reverted };
  }

  recomputeAll(): void {
    for (const r of this.page.regions) this.set(r.id, this.checkRegion(r.id));
  }

  /** Tamamlanan alan yüzdesi; 100 yalnızca tüm bölgeler tamamsa. */
  percent(): number {
    if (this.isFinished()) return 100;
    return Math.min(99, Math.floor((this.completeArea / this.totalArea) * 100));
  }

  isFinished(): boolean {
    return this.completeArea === this.totalArea && this.complete.every((c) => c === 1);
  }

  colorDone(color: number): boolean {
    return this.remainingByColor[color] === 0;
  }

  /** Seçili renkte kalan bölgelerden noktaya en yakını. */
  nextGap(color: number, near: { x: number; y: number }): number {
    let best = -1;
    let bestD = Infinity;
    for (const r of this.page.regions) {
      if (r.color !== color || this.complete[r.id]) continue;
      const dx = r.label.x - near.x;
      const dy = r.label.y - near.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = r.id;
      }
    }
    return best;
  }
}
