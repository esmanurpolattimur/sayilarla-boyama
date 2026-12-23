/**
 * Çizici. Katmanlar (alttan üste):
 *   1. beyaz sayfa  2. boya katmanı  3. vurgu (isteğe bağlı)  4. lines.png  5. semboller
 * Boya konturların ALTINDA kalır. Çizim yalnızca gerektiğinde, rAF içinde yapılır.
 */
import type { StrokeStyle } from "./brush";
import type { SheetLayout } from "./layout";
import type { LoadedPage } from "./page";
import { textColorFor } from "./page";
import type { Viewport } from "./viewport";

export const CANVAS_BG = "#2B2B2D";
export const SYMBOL_COLOR = "#2A2A2A";
export const MIN_SYMBOL_PX = 6;
const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';

export interface FillAnim {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  cx: number;
  cy: number;
  t: number; // 0..1
}

export interface RenderState {
  page: LoadedPage;
  layout: SheetLayout;
  view: Viewport;
  paint: HTMLCanvasElement;
  stroke: { canvas: HTMLCanvasElement; style: StrokeStyle } | null;
  fillAnim: FillAnim | null;
  highlight: HTMLCanvasElement | null;
  highlightScale: number;
  showLines: boolean;
  linesAlpha: number; // bitiş animasyonu için 1 -> 0
  complete: Uint8Array;
  colorDone: (c: number) => boolean;
  selected: number;
  flash: { color: number; t: number } | null;
  /** Bitişte sayfanın çevresine yaldızlı çerçeve (0 = yok, 1 = tam). */
  frame?: number;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private comp: HTMLCanvasElement | null = null;
  dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D desteklenmiyor");
    this.ctx = ctx;
  }

  resize(cssW: number, cssH: number): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    if (this.comp) {
      this.comp.width = this.canvas.width;
      this.comp.height = this.canvas.height;
    }
  }

  private compCanvas(): HTMLCanvasElement {
    if (!this.comp) {
      this.comp = document.createElement("canvas");
      this.comp.width = this.canvas.width;
      this.comp.height = this.canvas.height;
    }
    return this.comp;
  }

  render(s: RenderState): void {
    const ctx = this.ctx;
    const { layout: L, view } = s;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // arka plan (atölye masası) CSS'te; tuval saydam
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const [a, b, c, d, e, f] = view.matrix();
    ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr);
    const smooth = view.scale < 2;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = smooth ? "high" : "low";

    // 0. bitişte yaldızlı çerçeve
    if (s.frame && s.frame > 0) this.drawFrame(L.sheetW, L.sheetH, s.frame, dpr);

    // 1. sayfa
    ctx.shadowColor = "rgba(20,10,4,0.55)";
    ctx.shadowBlur = 36 * dpr;
    ctx.shadowOffsetY = 18 * dpr;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, L.sheetW, L.sheetH);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // çizim alanına geç
    ctx.translate(L.drawX, L.drawY);

    // 2. boya (+ canlı çizgi)
    if (s.stroke && s.stroke.style.eraser) {
      // silgi önizlemesi: boya katmanını ayrı tuvalde silip sonra bindir
      const comp = this.compCanvas();
      const cc = comp.getContext("2d")!;
      cc.setTransform(1, 0, 0, 1, 0, 0);
      cc.clearRect(0, 0, comp.width, comp.height);
      cc.setTransform(ctx.getTransform());
      cc.drawImage(s.paint, 0, 0);
      cc.globalAlpha = s.stroke.style.opacity;
      cc.globalCompositeOperation = "destination-out";
      cc.drawImage(s.stroke.canvas, 0, 0);
      cc.globalAlpha = 1;
      cc.globalCompositeOperation = "source-over";
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(comp, 0, 0);
      ctx.restore();
    } else {
      ctx.drawImage(s.paint, 0, 0);
      if (s.stroke) {
        ctx.globalAlpha = s.stroke.style.opacity;
        ctx.drawImage(s.stroke.canvas, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
    if (s.fillAnim) {
      const fa = s.fillAnim;
      const w = fa.canvas.width;
      const h = fa.canvas.height;
      const maxR = Math.hypot(Math.max(fa.cx - fa.x, fa.x + w - fa.cx), Math.max(fa.cy - fa.y, fa.y + h - fa.cy));
      ctx.save();
      ctx.beginPath();
      ctx.arc(fa.cx, fa.cy, Math.max(1, maxR * easeOut(fa.t)), 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(fa.canvas, fa.x, fa.y);
      ctx.restore();
    }

    // 3. vurgu
    if (s.highlight && s.showLines) {
      ctx.drawImage(s.highlight, 0, 0, L.drawW, L.drawH);
    }

    // 4. çizgiler, 5. semboller
    if (s.showLines && s.linesAlpha > 0) {
      ctx.globalAlpha = s.linesAlpha;
      ctx.drawImage(s.page.lines, 0, 0, L.drawW, L.drawH);
      this.drawSymbols(s);
      ctx.globalAlpha = 1;
    }

    // çerçeve
    ctx.strokeStyle = "#B4B4B8";
    ctx.lineWidth = Math.max(2, 1 / view.scale);
    ctx.strokeRect(-1, -1, L.drawW + 2, L.drawH + 2);
    ctx.translate(-L.drawX, -L.drawY);

    // palet (sayfayla birlikte yakınlaşır)
    if (s.linesAlpha > 0) {
      ctx.globalAlpha = s.linesAlpha;
      this.drawPalette(s);
      ctx.globalAlpha = 1;
    }
  }

  private drawSymbols(s: RenderState): void {
    const ctx = this.ctx;
    const { view, layout: L } = s;
    const vis = view.visiblePageRect();
    const x0 = vis.x0 - L.drawX;
    const y0 = vis.y0 - L.drawY;
    const x1 = vis.x1 - L.drawX;
    const y1 = vis.y1 - L.drawY;
    const minSize = MIN_SYMBOL_PX / view.scale;
    const palette = s.page.json.palette;
    ctx.fillStyle = SYMBOL_COLOR;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let curSize = -1;
    for (const r of s.page.json.regions) {
      if (s.complete[r.id]) continue;
      const { x, y, size } = r.label;
      if (size < minSize) continue;
      if (x + size < x0 || x - size > x1 || y + size < y0 || y - size > y1) continue;
      if (size !== curSize) {
        ctx.font = `500 ${size}px ${FONT}`;
        curSize = size;
      }
      ctx.fillText(palette[r.color].symbol, x + 0.5, y + 0.5 + size * 0.04);
    }
  }

  private drawFrame(w: number, h: number, alpha: number, dpr: number): void {
    const ctx = this.ctx;
    const t = Math.max(w, h) * 0.055;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(20,10,4,0.6)";
    ctx.shadowBlur = 40 * dpr;
    ctx.shadowOffsetY = 20 * dpr;
    const g = ctx.createLinearGradient(-t, -t, w + t, h + t);
    g.addColorStop(0, "#f3d98f");
    g.addColorStop(0.3, "#b8892f");
    g.addColorStop(0.55, "#f0cf7a");
    g.addColorStop(0.8, "#9a6f22");
    g.addColorStop(1, "#e4c070");
    ctx.fillStyle = g;
    ctx.fillRect(-t, -t, w + 2 * t, h + 2 * t);
    ctx.shadowColor = "transparent";
    ctx.lineWidth = t * 0.12;
    ctx.strokeStyle = "rgba(90,60,15,0.55)";
    ctx.strokeRect(-t * 0.55, -t * 0.55, w + t * 1.1, h + t * 1.1);
    ctx.strokeStyle = "rgba(255,240,190,0.6)";
    ctx.strokeRect(-t * 0.25, -t * 0.25, w + t * 0.5, h + t * 0.5);
    ctx.restore();
  }

  private drawPalette(s: RenderState): void {
    const ctx = this.ctx;
    const palette = s.page.json.palette;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const box of s.layout.boxes) {
      const p = palette[box.index];
      ctx.fillStyle = p.hex;
      ctx.fillRect(box.x, box.y, box.s, box.s);
      if (isNearWhite(p.hex)) {
        ctx.strokeStyle = "#D0D0D4";
        ctx.lineWidth = 2;
        ctx.strokeRect(box.x + 1, box.y + 1, box.s - 2, box.s - 2);
      }
      const tc = textColorFor(p.hex);
      ctx.fillStyle = tc;
      ctx.font = `600 ${Math.round(box.s * 0.42)}px ${FONT}`;
      ctx.fillText(p.symbol, box.x + box.s / 2, box.y + box.s / 2 + box.s * 0.02);
      if (s.colorDone(box.index)) {
        ctx.font = `700 ${Math.round(box.s * 0.3)}px ${FONT}`;
        ctx.fillText("✓", box.x + box.s * 0.8, box.y + box.s * 0.2);
      }
      if (s.flash && s.flash.color === box.index) {
        const k = Math.sin(s.flash.t * Math.PI * 3) ** 2;
        ctx.fillStyle = `rgba(255,255,255,${0.7 * k})`;
        ctx.fillRect(box.x, box.y, box.s, box.s);
        ctx.strokeStyle = `rgba(255,170,0,${k})`;
        ctx.lineWidth = box.s * 0.1;
        ctx.strokeRect(box.x - box.s * 0.05, box.y - box.s * 0.05, box.s * 1.1, box.s * 1.1);
      }
    }
    const sel = s.layout.boxes[s.selected];
    if (sel) {
      const lw = Math.max(sel.s * 0.07, 3 / s.view.scale);
      ctx.strokeStyle = "#1C1C1E";
      ctx.lineWidth = lw;
      ctx.strokeRect(sel.x - lw * 0.5, sel.y - lw * 0.5, sel.s + lw, sel.s + lw);
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = lw * 0.45;
      ctx.strokeRect(sel.x + lw * 0.3, sel.y + lw * 0.3, sel.s - lw * 0.6, sel.s - lw * 0.6);
    }
  }
}

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

function isNearWhite(hex: string): boolean {
  const v = parseInt(hex.slice(1), 16);
  return ((v >> 16) & 255) > 235 && ((v >> 8) & 255) > 235 && (v & 255) > 235;
}

/**
 * Vurgu katmanı: seçili rengin boyanmamış bölgeleri hafif gri taramalı.
 * Yarım çözünürlükte üretilir (bellek ve hız için).
 */
export function buildHighlight(
  page: LoadedPage,
  color: number,
  complete: Uint8Array,
  target: HTMLCanvasElement | null,
): HTMLCanvasElement {
  const { width, height, regions } = page.json;
  const k = 2;
  const w = Math.ceil(width / k);
  const h = Math.ceil(height / k);
  const cv = target ?? document.createElement("canvas");
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  const ctx = cv.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const map = page.regionMap;
  const want = new Uint8Array(regions.length);
  for (const r of regions) if (r.color === color && !complete[r.id]) want[r.id] = 1;
  for (const r of regions) {
    if (!want[r.id]) continue;
    const [bx0, by0, bx1, by1] = r.bbox;
    for (let y = Math.floor(by0 / k); y <= Math.floor(by1 / k); y++) {
      for (let x = Math.floor(bx0 / k); x <= Math.floor(bx1 / k); x++) {
        const id = map[Math.min(height - 1, y * k) * width + Math.min(width - 1, x * k)];
        if (id !== r.id) continue;
        const stripe = (x + y) % 6 < 2;
        const p = (y * w + x) * 4;
        d[p] = d[p + 1] = d[p + 2] = 120;
        d[p + 3] = stripe ? 110 : 28;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}
