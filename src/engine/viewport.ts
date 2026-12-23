/**
 * Görünüm: sayfa (kâğıt) koordinatından ekran CSS pikseline tek bir benzerlik dönüşümü.
 *   ekran = R(rot) * S(scale) * sayfa + (tx, ty)
 * Matris: [a c e; b d f] = [s·cos  -s·sin  tx; s·sin  s·cos  ty]
 */
export interface Pt {
  x: number;
  y: number;
}

export const MAX_SCALE = 12;

export class Viewport {
  scale = 1;
  rot = 0;
  tx = 0;
  ty = 0;
  screenW = 1;
  screenH = 1;
  /** Ekranın üst/sol tarafında çubukların kapladığı alan (sığdırma hesabı için). */
  insetTop = 0;
  insetLeft = 0;
  /** Sağdaki palet sütunu ve alttaki araç/palet tepsisi (sığdırma ve ortalama için). */
  insetRight = 0;
  insetBottom = 0;

  constructor(
    public contentW: number,
    public contentH: number,
  ) {}

  matrix(): [number, number, number, number, number, number] {
    const c = Math.cos(this.rot) * this.scale;
    const s = Math.sin(this.rot) * this.scale;
    return [c, s, -s, c, this.tx, this.ty];
  }

  toScreen(p: Pt): Pt {
    const [a, b, c, d, e, f] = this.matrix();
    return { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f };
  }

  toPage(p: Pt): Pt {
    const x = p.x - this.tx;
    const y = p.y - this.ty;
    const cos = Math.cos(-this.rot) / this.scale;
    const sin = Math.sin(-this.rot) / this.scale;
    return { x: cos * x - sin * y, y: sin * x + cos * y };
  }

  /** Sığdırmada kenar boşluğu (bitişte çerçeve için büyür). */
  pad = 24;

  fitScale(): number {
    const pad = this.pad;
    const w = Math.max(50, this.screenW - this.insetLeft - this.insetRight - 2 * pad);
    const h = Math.max(50, this.screenH - this.insetTop - this.insetBottom - 2 * pad);
    return Math.min(w / this.contentW, h / this.contentH);
  }

  minScale(): number {
    return this.fitScale();
  }

  maxScale(): number {
    return Math.max(MAX_SCALE, this.fitScale());
  }

  /** Sayfayı ekrana sığdıran durum. */
  fitState(): { scale: number; rot: number; tx: number; ty: number } {
    const scale = this.fitScale();
    const cx = w2(this);
    const cy = h2(this);
    return { scale, rot: 0, tx: cx - (this.contentW * scale) / 2, ty: cy - (this.contentH * scale) / 2 };
  }

  fit(): void {
    Object.assign(this, this.fitState());
  }

  /** Ekran noktası sabit kalacak şekilde ölçekle. */
  zoomAt(p: Pt, factor: number): void {
    const target = clamp(this.scale * factor, this.minScale(), this.maxScale());
    const page = this.toPage(p);
    this.scale = target;
    const q = this.toScreen(page);
    this.tx += p.x - q.x;
    this.ty += p.y - q.y;
  }

  pan(dx: number, dy: number): void {
    this.tx += dx;
    this.ty += dy;
    this.constrain();
  }

  /**
   * İki parmak jesti: başlangıç durumu + iki başlangıç ve iki güncel nokta.
   * Parmakların orta noktası altındaki sayfa noktası, yeni orta noktaya taşınır.
   */
  applyGesture(
    start: { scale: number; rot: number; tx: number; ty: number },
    a0: Pt,
    b0: Pt,
    a1: Pt,
    b1: Pt,
    allowRotate = true,
  ): void {
    const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
    const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y) || 1;
    const ang0 = Math.atan2(b0.y - a0.y, b0.x - a0.x);
    const ang1 = Math.atan2(b1.y - a1.y, b1.x - a1.x);
    const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
    const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
    Object.assign(this, start);
    const anchor = this.toPage(m0);
    this.scale = clamp(start.scale * (d1 / d0), this.minScale(), this.maxScale());
    this.rot = allowRotate ? start.rot + (ang1 - ang0) : start.rot;
    const q = this.toScreen(anchor);
    this.tx += m1.x - q.x;
    this.ty += m1.y - q.y;
    this.constrain();
  }

  /** Sayfanın tamamen ekran dışına kaçmasını önler. */
  constrain(): void {
    const corners = [
      this.toScreen({ x: 0, y: 0 }),
      this.toScreen({ x: this.contentW, y: 0 }),
      this.toScreen({ x: 0, y: this.contentH }),
      this.toScreen({ x: this.contentW, y: this.contentH }),
    ];
    const minX = Math.min(...corners.map((c) => c.x));
    const maxX = Math.max(...corners.map((c) => c.x));
    const minY = Math.min(...corners.map((c) => c.y));
    const maxY = Math.max(...corners.map((c) => c.y));
    const keep = 80;
    if (maxX < keep) this.tx += keep - maxX;
    if (minX > this.screenW - keep) this.tx -= minX - (this.screenW - keep);
    if (maxY < keep) this.ty += keep - maxY;
    if (minY > this.screenH - keep) this.ty -= minY - (this.screenH - keep);
  }

  /** Görünür sayfa alanının eksen hizalı sınır kutusu. */
  visiblePageRect(): { x0: number; y0: number; x1: number; y1: number } {
    const pts = [
      this.toPage({ x: 0, y: 0 }),
      this.toPage({ x: this.screenW, y: 0 }),
      this.toPage({ x: 0, y: this.screenH }),
      this.toPage({ x: this.screenW, y: this.screenH }),
    ];
    return {
      x0: Math.min(...pts.map((p) => p.x)),
      y0: Math.min(...pts.map((p) => p.y)),
      x1: Math.max(...pts.map((p) => p.x)),
      y1: Math.max(...pts.map((p) => p.y)),
    };
  }

  snapshot() {
    return { scale: this.scale, rot: this.rot, tx: this.tx, ty: this.ty };
  }

  /** Ekran boyutu değişince (döndürme vb.) ekran merkezindeki sayfa noktasını koru. */
  resize(w: number, h: number): void {
    const center = this.toPage({ x: this.screenW / 2, y: this.screenH / 2 });
    const wasFit = Math.abs(this.scale - this.fitScale()) < 1e-6;
    this.screenW = w;
    this.screenH = h;
    if (wasFit) {
      const rot = this.rot;
      this.fit();
      this.rot = rot;
      if (rot !== 0) this.centerOn(center, this.scale);
      return;
    }
    this.scale = clamp(this.scale, this.minScale(), this.maxScale());
    this.centerOn(center, this.scale);
  }

  centerOn(p: Pt, scale: number): void {
    this.scale = scale;
    const q = this.toScreen(p);
    this.tx += w2(this) - q.x;
    this.ty += h2(this) - q.y;
  }
}

function w2(v: Viewport) {
  return v.insetLeft + (v.screenW - v.insetLeft - v.insetRight) / 2;
}
function h2(v: Viewport) {
  return v.insetTop + (v.screenH - v.insetTop - v.insetBottom) / 2;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export type ViewState = { scale: number; rot: number; tx: number; ty: number };

export function lerpState(a: ViewState, b: ViewState, t: number): ViewState {
  let dr = b.rot - a.rot;
  dr = Math.atan2(Math.sin(dr), Math.cos(dr));
  return {
    scale: a.scale * Math.pow(b.scale / a.scale, t),
    rot: a.rot + dr * t,
    tx: a.tx + (b.tx - a.tx) * t,
    ty: a.ty + (b.ty - a.ty) * t,
  };
}
