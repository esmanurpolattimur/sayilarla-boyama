/**
 * Sol panel (solak seçeneğinde sağ): boyut kaydırıcısı, kare damlalık düğmesi,
 * opaklık kaydırıcısı, geri al, yinele.
 */
import { icons } from "./icons";

export interface SidebarHandlers {
  size(pct: number, dragging: boolean): void;
  opacity(pct: number, dragging: boolean): void;
  picker(): void;
  eraser(): void;
  undo(): void;
  redo(): void;
}

class VSlider {
  readonly el: HTMLElement;
  private fill: HTMLElement;
  private knob: HTMLElement;
  value = 50;

  constructor(
    label: string,
    private min: number,
    private max: number,
    onChange: (v: number, dragging: boolean) => void,
  ) {
    const el = document.createElement("div");
    el.className = "vslider";
    el.setAttribute("role", "slider");
    el.setAttribute("aria-label", label);
    el.setAttribute("aria-valuemin", String(min));
    el.setAttribute("aria-valuemax", String(max));
    el.tabIndex = 0;
    el.innerHTML = `<div class="track"><div class="fill"></div></div><div class="knob"></div>`;
    this.el = el;
    this.fill = el.querySelector(".fill")!;
    this.knob = el.querySelector(".knob")!;
    let active = -1;
    const fromEvent = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const t = 1 - (e.clientY - r.top - 6) / (r.height - 12);
      return Math.round(min + Math.min(1, Math.max(0, t)) * (max - min));
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      active = e.pointerId;
      el.setPointerCapture(active);
      this.set(fromEvent(e));
      onChange(this.value, true);
    });
    el.addEventListener("pointermove", (e) => {
      if (e.pointerId !== active) return;
      this.set(fromEvent(e));
      onChange(this.value, true);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      active = -1;
      onChange(this.value, false);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("keydown", (e) => {
      const d = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      this.set(this.value + d);
      onChange(this.value, false);
    });
  }

  set(v: number): void {
    this.value = Math.min(this.max, Math.max(this.min, Math.round(v)));
    const t = (this.value - this.min) / (this.max - this.min);
    this.fill.style.height = `${t * 100}%`;
    this.knob.style.top = `calc(6px + ${(1 - t) * 100}% - ${(1 - t) * 12}px)`;
    this.el.setAttribute("aria-valuenow", String(this.value));
  }
}

export class Sidebar {
  readonly el: HTMLElement;
  readonly sizeSlider: VSlider;
  readonly opacitySlider: VSlider;
  private pickerBtn: HTMLButtonElement;
  private eraserBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;

  constructor(h: SidebarHandlers) {
    const el = document.createElement("div");
    el.className = "sidebar";
    this.sizeSlider = new VSlider("Boyut", 1, 100, h.size);
    this.opacitySlider = new VSlider("Opaklık", 1, 100, h.opacity);
    this.pickerBtn = document.createElement("button");
    this.pickerBtn.className = "sq-btn";
    this.pickerBtn.title = "Damlalık";
    this.pickerBtn.setAttribute("aria-label", "Damlalık");
    this.pickerBtn.innerHTML = icons.picker;
    this.pickerBtn.onclick = () => h.picker();
    this.eraserBtn = document.createElement("button");
    this.eraserBtn.className = "sq-btn eraser-btn";
    this.eraserBtn.title = "Silgi: çiz ya da bölgeye basılı tut";
    this.eraserBtn.setAttribute("aria-label", "Silgi");
    this.eraserBtn.setAttribute("aria-pressed", "false");
    this.eraserBtn.innerHTML = `${icons.eraser}<span>Silgi</span>`;
    this.eraserBtn.onclick = () => h.eraser();
    this.undoBtn = document.createElement("button");
    this.undoBtn.className = "icon-btn";
    this.undoBtn.title = "Geri al";
    this.undoBtn.setAttribute("aria-label", "Geri al");
    this.undoBtn.innerHTML = icons.undo;
    this.undoBtn.onclick = () => h.undo();
    this.redoBtn = document.createElement("button");
    this.redoBtn.className = "icon-btn";
    this.redoBtn.title = "Yinele";
    this.redoBtn.setAttribute("aria-label", "Yinele");
    this.redoBtn.innerHTML = icons.redo;
    this.redoBtn.onclick = () => h.redo();
    el.append(this.sizeSlider.el, this.pickerBtn, this.eraserBtn, this.opacitySlider.el, this.undoBtn, this.redoBtn);
    this.el = el;
  }

  setLeftHanded(left: boolean): void {
    // solak: panel sağa
    this.el.classList.toggle("right", left);
  }

  setPicker(on: boolean): void {
    this.pickerBtn.classList.toggle("active", on);
  }

  setEraser(on: boolean): void {
    this.eraserBtn.classList.toggle("active", on);
    this.eraserBtn.setAttribute("aria-pressed", String(on));
  }

  setUndoRedo(canUndo: boolean, canRedo: boolean): void {
    this.undoBtn.disabled = !canUndo;
    this.redoBtn.disabled = !canRedo;
  }

  /** Boyut kaydırıcısının ekran konumu (önizleme kutusu için). */
  sizeAnchor(): DOMRect {
    return this.sizeSlider.el.getBoundingClientRect();
  }
}
