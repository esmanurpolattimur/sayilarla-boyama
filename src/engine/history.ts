/**
 * Geri al / yinele: işlem başına yalnızca değişen 256x256 karoların önceki hâli saklanır.
 * Yinele için sonraki hâl, geri alma anında (ilk kez) yakalanır.
 * Bellek sınırı aşılırsa en eski adım silinir.
 */
import { clipRect, type Rect, type Surface } from "./surface";

export const TILE = 256;
export const MAX_BYTES = 150 * 1024 * 1024;

interface TileSnap {
  rect: Rect;
  before: Uint8ClampedArray;
  after: Uint8ClampedArray | null;
}

export interface Step<T> {
  tiles: TileSnap[];
  meta: T;
  bytes: number;
}

export function tilesForRect(r: Rect, width: number, height: number): Rect[] {
  const c = clipRect(r, width, height);
  if (!c) return [];
  const out: Rect[] = [];
  const tx0 = Math.floor(c.x / TILE);
  const ty0 = Math.floor(c.y / TILE);
  const tx1 = Math.floor((c.x + c.w - 1) / TILE);
  const ty1 = Math.floor((c.y + c.h - 1) / TILE);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const x = tx * TILE;
      const y = ty * TILE;
      out.push({ x, y, w: Math.min(TILE, width - x), h: Math.min(TILE, height - y) });
    }
  }
  return out;
}

export class History<T = unknown> {
  private undoStack: Step<T>[] = [];
  private redoStack: Step<T>[] = [];
  private bytes = 0;
  /** Bellek nedeniyle düşürülen eski adım sayısı (bilgi amaçlı). */
  dropped = 0;

  constructor(
    private surface: Surface,
    private maxBytes = MAX_BYTES,
  ) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get undoCount(): number {
    return this.undoStack.length;
  }
  get redoCount(): number {
    return this.redoStack.length;
  }
  get memoryBytes(): number {
    return this.bytes;
  }

  /**
   * Yüzey değişmeden ÖNCE çağrılır: dikdörtgenin kapsadığı karoların kopyasını alır.
   * Ardından yüzey değiştirilir ve commit() çağrılır.
   */
  capture(rect: Rect): TileSnap[] {
    return tilesForRect(rect, this.surface.width, this.surface.height).map((t) => ({
      rect: t,
      before: this.surface.read(t),
      after: null,
    }));
  }

  commit(tiles: TileSnap[], meta: T): void {
    if (tiles.length === 0) return;
    this.clearRedo();
    const bytes = tiles.reduce((s, t) => s + t.before.byteLength, 0);
    this.undoStack.push({ tiles, meta, bytes });
    this.bytes += bytes;
    this.enforceLimit();
  }

  /** Son adımı geri alır; değişen dikdörtgenleri ve adım bilgisini döndürür. */
  undo(): { rects: Rect[]; meta: T } | null {
    const step = this.undoStack.pop();
    if (!step) return null;
    for (const t of step.tiles) {
      if (!t.after) {
        t.after = this.surface.read(t.rect);
        step.bytes += t.after.byteLength;
        this.bytes += t.after.byteLength;
      }
      this.surface.write(t.rect, t.before);
    }
    this.redoStack.push(step);
    this.enforceLimit();
    return { rects: step.tiles.map((t) => t.rect), meta: step.meta };
  }

  redo(): { rects: Rect[]; meta: T } | null {
    const step = this.redoStack.pop();
    if (!step) return null;
    for (const t of step.tiles) {
      if (t.after) this.surface.write(t.rect, t.after);
    }
    this.undoStack.push(step);
    return { rects: step.tiles.map((t) => t.rect), meta: step.meta };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.bytes = 0;
  }

  private clearRedo(): void {
    for (const s of this.redoStack) this.bytes -= s.bytes;
    this.redoStack = [];
  }

  private enforceLimit(): void {
    while (this.bytes > this.maxBytes && this.undoStack.length > 1) {
      const old = this.undoStack.shift()!;
      this.bytes -= old.bytes;
      this.dropped++;
    }
  }
}
