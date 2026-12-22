/**
 * Girdi: kalem/parmak/fare ayrımı ve jestler (Pointer Events).
 *
 * | Kalem                   | boyar                                              |
 * | Tek parmak              | kalem hiç kullanılmadıysa boyar, kullanıldıysa kaydırır |
 * | İki parmak sürükleme    | kaydır, yakınlaştır, döndür                        |
 * | İki / üç parmak dokunuş | geri al / yinele                                   |
 * | 400 ms basılı tutma     | bölgeyi doldur (6 px'ten fazla oynarsa iptal)      |
 */
import type { Pt } from "./viewport";

export interface StrokePoint {
  x: number; // ekran CSS px
  y: number;
  pressure: number; // 0..1, fare/parmakta 1
}

export interface InputHandlers {
  /** false dönerse çizim başlamaz (ör. palete dokunuş). */
  strokeStart(p: StrokePoint, kind: "pen" | "touch" | "mouse"): boolean;
  strokeMove(points: StrokePoint[]): void;
  strokeEnd(): void;
  strokeCancel(): void;
  gestureStart(): void;
  gesture(a0: Pt, b0: Pt, a1: Pt, b1: Pt): void;
  gestureEnd(quickPinchIn: boolean): void;
  pan(dx: number, dy: number): void;
  panEnd(): void;
  wheelZoom(p: Pt, factor: number): void;
  twoFingerTap(): void;
  threeFingerTap(): void;
  longPress(p: Pt): void;
  penDetected(): void;
}

export const CANCEL_WINDOW_MS = 80;
export const LONG_PRESS_MS = 400;
export const LONG_PRESS_SLOP = 6;
const TAP_MAX_MS = 300;
const TAP_SLOP = 12;

type Mode = "none" | "draw" | "pan" | "gesture" | "dead";

interface TouchInfo {
  id: number;
  start: Pt;
  cur: Pt;
}

export class InputController {
  penUsed = false;
  spaceHeld = false;
  private mode: Mode = "none";
  private drawPointer = -1;
  private drawStartTime = 0;
  private drawStart: Pt = { x: 0, y: 0 };
  private longTimer = 0;
  private touches = new Map<number, TouchInfo>();
  private panPointer = -1;
  private panLast: Pt = { x: 0, y: 0 };
  private gestureIds: [number, number] = [-1, -1];
  private gestureStartPts: [Pt, Pt] = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  private gestureT0 = 0;
  private gestureMaxTouches = 0;
  private gestureMoved = 0;
  private gestureLastDist = 0;
  private penDown = false;

  constructor(
    private el: HTMLElement,
    private h: InputHandlers,
  ) {
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", this.onDown, { passive: false });
    el.addEventListener("pointermove", this.onMove, { passive: false });
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("pointercancel", this.onCancel);
    el.addEventListener("lostpointercapture", this.onLostCapture);
    el.addEventListener("wheel", this.onWheel, { passive: false });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    // iOS Safari: sayfa yakınlaştırmasını engelle
    el.addEventListener("gesturestart", (e) => e.preventDefault());
  }

  destroy(): void {
    this.el.removeEventListener("pointerdown", this.onDown);
    this.el.removeEventListener("pointermove", this.onMove);
    this.el.removeEventListener("pointerup", this.onUp);
    this.el.removeEventListener("pointercancel", this.onCancel);
    this.el.removeEventListener("lostpointercapture", this.onLostCapture);
    this.el.removeEventListener("wheel", this.onWheel);
    clearTimeout(this.longTimer);
  }

  get isDrawing(): boolean {
    return this.mode === "draw";
  }

  private pt(e: PointerEvent): Pt {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private sp(e: PointerEvent): StrokePoint {
    const p = this.pt(e);
    const pressure = e.pointerType === "pen" ? (e.pressure > 0 ? e.pressure : 0.5) : 1;
    return { x: p.x, y: p.y, pressure };
  }

  private startDraw(e: PointerEvent, kind: "pen" | "touch" | "mouse"): void {
    const p = this.sp(e);
    if (!this.h.strokeStart(p, kind)) {
      this.mode = "dead";
      this.drawPointer = e.pointerId;
      return;
    }
    this.mode = "draw";
    this.drawPointer = e.pointerId;
    this.drawStartTime = performance.now();
    this.drawStart = { x: p.x, y: p.y };
    clearTimeout(this.longTimer);
    this.longTimer = window.setTimeout(() => {
      if (this.mode !== "draw" || this.drawPointer !== e.pointerId) return;
      this.h.strokeCancel();
      this.mode = "dead";
      this.h.longPress(this.drawStart);
    }, LONG_PRESS_MS);
  }

  private onDown = (e: PointerEvent): void => {
    e.preventDefault();
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* yoksay */
    }
    if (e.pointerType === "pen") {
      this.penDown = true;
      if (!this.penUsed) {
        this.penUsed = true;
        this.h.penDetected();
      }
      // avuç içi: devam eden parmak işlemlerini kapat
      if (this.mode === "draw") this.h.strokeCancel();
      if (this.mode === "gesture") this.h.gestureEnd(false);
      if (this.mode === "pan") this.h.panEnd();
      this.touches.clear();
      this.startDraw(e, "pen");
      return;
    }
    if (e.pointerType === "touch") {
      if (this.penDown) return; // kalem temas hâlindeyken dokunuşları yoksay
      const p = this.pt(e);
      this.touches.set(e.pointerId, { id: e.pointerId, start: p, cur: p });
      const n = this.touches.size;
      if (n === 1) {
        if (this.penUsed) {
          this.mode = "pan";
          this.panPointer = e.pointerId;
          this.panLast = p;
        } else {
          this.startDraw(e, "touch");
        }
      } else if (n === 2) {
        if (this.mode === "draw") {
          if (performance.now() - this.drawStartTime <= CANCEL_WINDOW_MS) {
            clearTimeout(this.longTimer);
            this.h.strokeCancel();
            this.beginGesture();
          }
          // 80 ms'den sonra gelen ikinci parmak çizimi bozmaz
        } else if (this.mode === "pan" || this.mode === "none" || this.mode === "dead") {
          if (this.mode === "pan") this.h.panEnd();
          this.beginGesture();
        }
      } else if (n >= 3 && this.mode === "gesture") {
        this.gestureMaxTouches = Math.max(this.gestureMaxTouches, n);
      }
      return;
    }
    // fare
    if (e.button === 1 || (e.button === 0 && this.spaceHeld)) {
      this.mode = "pan";
      this.panPointer = e.pointerId;
      this.panLast = this.pt(e);
    } else if (e.button === 0) {
      this.startDraw(e, "mouse");
    }
  };

  private beginGesture(): void {
    const ids = [...this.touches.keys()].slice(0, 2) as [number, number];
    this.gestureIds = ids;
    const a = this.touches.get(ids[0])!;
    const b = this.touches.get(ids[1])!;
    this.gestureStartPts = [{ ...a.cur }, { ...b.cur }];
    this.gestureT0 = performance.now();
    this.gestureMaxTouches = this.touches.size;
    this.gestureMoved = 0;
    this.gestureLastDist = Math.hypot(b.cur.x - a.cur.x, b.cur.y - a.cur.y);
    this.mode = "gesture";
    this.h.gestureStart();
  }

  private onMove = (e: PointerEvent): void => {
    if (e.pointerType === "touch") {
      const t = this.touches.get(e.pointerId);
      if (t) {
        t.cur = this.pt(e);
        this.gestureMoved = Math.max(this.gestureMoved, Math.hypot(t.cur.x - t.start.x, t.cur.y - t.start.y));
      }
    }
    if (this.mode === "draw" && e.pointerId === this.drawPointer) {
      const evs = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
      const list = (evs.length ? evs : [e]).map((ev) => this.sp(ev));
      const last = list[list.length - 1];
      if (Math.hypot(last.x - this.drawStart.x, last.y - this.drawStart.y) > LONG_PRESS_SLOP) {
        clearTimeout(this.longTimer);
      }
      this.h.strokeMove(list);
    } else if (this.mode === "pan" && e.pointerId === this.panPointer) {
      const p = this.pt(e);
      this.h.pan(p.x - this.panLast.x, p.y - this.panLast.y);
      this.panLast = p;
    } else if (this.mode === "gesture" && this.gestureIds.includes(e.pointerId)) {
      const a = this.touches.get(this.gestureIds[0]);
      const b = this.touches.get(this.gestureIds[1]);
      if (a && b) {
        this.gestureLastDist = Math.hypot(b.cur.x - a.cur.x, b.cur.y - a.cur.y);
        this.h.gesture(this.gestureStartPts[0], this.gestureStartPts[1], a.cur, b.cur);
      }
    }
  };

  private finishGesture(cancelled: boolean): void {
    const dt = performance.now() - this.gestureT0;
    const [a0, b0] = this.gestureStartPts;
    const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
    const quickPinch = !cancelled && dt < 350 && this.gestureLastDist / d0 < 0.6;
    this.h.gestureEnd(quickPinch);
    if (!cancelled && dt < TAP_MAX_MS && this.gestureMoved < TAP_SLOP) {
      if (this.gestureMaxTouches === 2) this.h.twoFingerTap();
      else if (this.gestureMaxTouches >= 3) this.h.threeFingerTap();
    }
  }

  private onUp = (e: PointerEvent): void => {
    this.release(e, false);
  };

  private onCancel = (e: PointerEvent): void => {
    this.release(e, true);
  };

  private onLostCapture = (e: PointerEvent): void => {
    // tarayıcı yakalamayı elimizden aldıysa yarım işlemi düzgün kapat
    if (this.touches.has(e.pointerId) || e.pointerId === this.drawPointer || e.pointerId === this.panPointer) {
      this.release(e, true);
    }
  };

  private release(e: PointerEvent, cancelled: boolean): void {
    if (e.pointerType === "pen") this.penDown = false;
    const wasTouch = this.touches.delete(e.pointerId);
    if (this.mode === "draw" && e.pointerId === this.drawPointer) {
      clearTimeout(this.longTimer);
      if (cancelled) this.h.strokeCancel();
      else this.h.strokeEnd();
      this.mode = "none";
      this.drawPointer = -1;
    } else if (this.mode === "dead" && e.pointerId === this.drawPointer) {
      this.mode = "none";
      this.drawPointer = -1;
    } else if (this.mode === "pan" && e.pointerId === this.panPointer) {
      this.h.panEnd();
      this.mode = "none";
      this.panPointer = -1;
    } else if (this.mode === "gesture" && wasTouch) {
      if (this.touches.size === 0) {
        this.finishGesture(cancelled);
        this.mode = "none";
      } else if (this.gestureIds.includes(e.pointerId)) {
        // jest parmaklarından biri kalktı: kalanlar bitene dek bekle, tek parmakla çizme
        if (this.touches.size >= 2) {
          const before = this.gestureMaxTouches;
          const moved = this.gestureMoved;
          const t0 = this.gestureT0;
          this.h.gestureEnd(false);
          this.beginGesture();
          this.gestureMaxTouches = Math.max(before, this.gestureMaxTouches);
          this.gestureMoved = moved;
          this.gestureT0 = t0;
        }
      }
    }
    if (this.touches.size === 0 && this.mode === "gesture") this.mode = "none";
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const r = this.el.getBoundingClientRect();
    const p = { x: e.clientX - r.left, y: e.clientY - r.top };
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 400;
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5) {
      this.h.pan(-e.deltaX, 0);
      this.h.panEnd();
      return;
    }
    const k = e.ctrlKey ? 0.01 : 0.0018;
    this.h.wheelZoom(p, Math.exp(-dy * k));
  };
}
