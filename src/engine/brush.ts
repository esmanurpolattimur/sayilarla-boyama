/**
 * Fırça: yuvarlak, sert kenarlı (kenar tuval kenar yumuşatmasıyla hafif yumuşak).
 * Çizgi geçici bir tuvale TAM OPAK çizilir; bitince seçili opaklıkla boya katmanına aktarılır.
 * Böylece üst üste gelen noktalar koyulaşmaz. Silgi aynı motoru destination-out ile kullanır.
 */
import type { Rect } from "./surface";
import { unionRect } from "./surface";

export const SIZE_MIN_PX = 2;
export const SIZE_MAX_PX = 160;
export const DEFAULT_SIZE_PCT = 12;

export function sizePctToPx(pct: number): number {
  const p = Math.min(100, Math.max(1, pct));
  return SIZE_MIN_PX + ((p - 1) / 99) * (SIZE_MAX_PX - SIZE_MIN_PX);
}

/** Basınç boyutu %60-100 arasında etkiler. */
export function pressureScale(pressure: number): number {
  return 0.6 + 0.4 * Math.min(1, Math.max(0, pressure));
}

export interface StrokeStyle {
  color: string;
  sizePx: number;
  opacity: number; // 0..1
  eraser: boolean;
  /** Yardımlı modda çizginin kırpıldığı bölge, yoksa -1. */
  clipRegion: number;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type MaskSource = CanvasImageSource & { width: number; height: number };

/**
 * Noktaları quadratic eğrilerle birleştirerek geçici tuvale çizer.
 * Noktalar çizim (sayfa pikseli) koordinatındadır: [x, y, basınç].
 */
export class StrokeRasterizer {
  private pts: [number, number, number][] = [];
  dirty: Rect | null = null;

  constructor(
    private ctx: Ctx,
    private style: StrokeStyle,
    private mask: { src: MaskSource; x: number; y: number } | null = null,
  ) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = style.eraser ? "#000" : style.color;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.restore();
  }

  get points(): ReadonlyArray<[number, number, number]> {
    return this.pts;
  }

  private width(p: number): number {
    return this.style.sizePx * pressureScale(p);
  }

  add(x: number, y: number, pressure: number): Rect | null {
    const pts = this.pts;
    const last = pts[pts.length - 1];
    if (last && Math.hypot(x - last[0], y - last[1]) < 0.35) return null;
    pts.push([x, y, pressure]);
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = ctx.fillStyle = this.style.eraser ? "#000" : this.style.color;
    let seg: Rect;
    const n = pts.length;
    if (n === 1) {
      const r = this.width(pressure) / 2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      seg = { x: x - r - 2, y: y - r - 2, w: 2 * r + 4, h: 2 * r + 4 };
    } else {
      // önceki orta noktadan yeni orta noktaya, kontrol noktası önceki nokta
      const p0 = n >= 3 ? mid(pts[n - 3], pts[n - 2]) : pts[n - 2];
      const c = pts[n - 2];
      const p1 = mid(pts[n - 2], pts[n - 1]);
      const w = this.width((c[2] + pts[n - 1][2]) / 2);
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.quadraticCurveTo(c[0], c[1], p1[0], p1[1]);
      ctx.stroke();
      seg = bboxOf([p0, c, p1], w / 2 + 2);
    }
    ctx.restore();
    this.clip(seg);
    this.dirty = unionRect(this.dirty, seg);
    return seg;
  }

  /** Son orta noktadan son noktaya kapanış parçası. */
  finish(): Rect | null {
    const pts = this.pts;
    const n = pts.length;
    if (n < 2) return null;
    const ctx = this.ctx;
    const a = mid(pts[n - 2], pts[n - 1]);
    const b = pts[n - 1];
    const w = this.width(b[2]);
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    ctx.strokeStyle = this.style.eraser ? "#000" : this.style.color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.restore();
    const seg = bboxOf([a, b], w / 2 + 2);
    this.clip(seg);
    this.dirty = unionRect(this.dirty, seg);
    return seg;
  }

  private clip(seg: Rect): void {
    if (!this.mask) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(seg.x, seg.y, seg.w, seg.h);
    ctx.clip();
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(this.mask.src, this.mask.x, this.mask.y);
    ctx.restore();
  }
}

function mid(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

function bboxOf(pts: [number, number, number][], pad: number): Rect {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  return { x: x0, y: y0, w: Math.max(...xs) + pad - x0, h: Math.max(...ys) + pad - y0 };
}

/** Geçici çizgi tuvalini boya katmanına seçili opaklıkla aktarır. */
export function compositeStroke(dst: Ctx, stroke: CanvasImageSource, rect: Rect, style: StrokeStyle): void {
  dst.save();
  dst.globalAlpha = style.opacity;
  dst.globalCompositeOperation = style.eraser ? "destination-out" : "source-over";
  dst.drawImage(stroke, rect.x, rect.y, rect.w, rect.h, rect.x, rect.y, rect.w, rect.h);
  dst.restore();
}
