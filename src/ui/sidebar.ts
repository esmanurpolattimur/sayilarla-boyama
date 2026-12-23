import { icons } from "./icons";

/**
 * Araç kavanozu (solak seçeneğinde sağda): fırça, silgi, damlalık; altında kalınlık ve opaklık.
 * Dar ekranda (telefon) CSS ile yatay tepsiye dönüşür.
 */

export interface SidebarHandlers {
  size(pct: number, dragging: boolean): void;
  opacity(pct: number, dragging: boolean): void;
  brush(): void;
  eraser(): void;
  picker(): void;
}

/** Dokunmatik dostu kaydırıcı. Yatay; klavye okları ile de çalışır. */
class Slider {
  readonly el: HTMLElement;
  private fill: HTMLElement;
  private knob: HTMLElement;
  private out: HTMLElement;
  value = 50;

  constructor(
    label: string,
    private min: number,
    private max: number,
    private fmt: (v: number) => string,
    onChange: (v: number, dragging: boolean) => void,
  ) {
    const el = document.createElement("div");
    el.className = "slider";
    el.innerHTML = `<div class="slider-head"><span></span><b></b></div>
      <div class="slider-track" role="slider" tabindex="0"><div class="fill"></div><div class="knob"></div></div>`;
    el.querySelector("span")!.textContent = label;
    const track = el.querySelector<HTMLElement>(".slider-track")!;
    track.setAttribute("aria-label", label);
    track.setAttribute("aria-valuemin", String(min));
    track.setAttribute("aria-valuemax", String(max));
    this.el = el;
    this.out = el.querySelector("b")!;
    this.fill = el.querySelector(".fill")!;
    this.knob = el.querySelector(".knob")!;
    let active = -1;
    const fromEvent = (e: PointerEvent) => {
      const r = track.getBoundingClientRect();
      const t = (e.clientX - r.left - 12) / Math.max(1, r.width - 24);
      return Math.round(min + Math.min(1, Math.max(0, t)) * (max - min));
    };
    track.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      active = e.pointerId;
      track.setPointerCapture(active);
      this.set(fromEvent(e));
      onChange(this.value, true);
    });
    track.addEventListener("pointermove", (e) => {
      if (e.pointerId !== active) return;
      this.set(fromEvent(e));
      onChange(this.value, true);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      active = -1;
      onChange(this.value, false);
    };
    track.addEventListener("pointerup", end);
    track.addEventListener("pointercancel", end);
    track.addEventListener("keydown", (e) => {
      const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      this.set(this.value + d);
      onChange(this.value, false);
    });
  }

  set(v: number): void {
    this.value = Math.min(this.max, Math.max(this.min, Math.round(v)));
    const t = (this.value - this.min) / (this.max - this.min);
    this.fill.style.width = `calc(12px + ${t} * (100% - 24px))`;
    this.knob.style.left = `calc(12px + ${t} * (100% - 24px))`;
    this.out.textContent = this.fmt(this.value);
    this.el.querySelector(".slider-track")!.setAttribute("aria-valuenow", String(this.value));
  }
}

const BRUSH_SVG = `<svg viewBox="0 0 44 360" aria-hidden="true" preserveAspectRatio="xMidYMax meet"><path class="tip" d="M22 4C13 24 11 50 13 80H31C33 50 31 24 22 4Z"/><path d="M22 8C19 20 18 32 19 44" stroke="rgba(255,255,255,0.45)" stroke-width="2" fill="none" stroke-linecap="round"/><rect x="12" y="78" width="20" height="48" rx="3" fill="#d4d8dd" stroke="#8d939a"/><path d="M12 94H32M12 110H32" stroke="#8d939a"/><rect x="14" y="124" width="16" height="232" rx="8" fill="#a8652f"/><rect x="16" y="128" width="4" height="224" rx="2" fill="rgba(255,255,255,0.22)"/></svg>`;
const ERASER_SVG = `<svg viewBox="0 0 36 300" aria-hidden="true" preserveAspectRatio="xMidYMax meet"><rect x="7" y="4" width="22" height="40" rx="6" fill="#f2a7b6" stroke="#b56a7a"/><rect x="6" y="40" width="24" height="18" fill="#c9ccd1" stroke="#8d939a"/><rect x="8" y="58" width="20" height="240" fill="#2f6e5a"/><rect x="10" y="62" width="4" height="232" fill="rgba(255,255,255,0.2)"/></svg>`;
const DROPPER_SVG = `<svg viewBox="0 0 36 320" aria-hidden="true" preserveAspectRatio="xMidYMax meet"><ellipse cx="18" cy="30" rx="13" ry="26" fill="#2b2522"/><rect x="9" y="50" width="18" height="10" rx="2" fill="#5a4a40"/><path d="M11 60H25V290L18 316L11 290Z" fill="rgba(210,235,255,0.55)" stroke="#9fb8cc" stroke-width="1.5"/></svg>`;
const JAR_SVG = `<svg class="jar-pot" viewBox="0 0 210 200" aria-hidden="true" preserveAspectRatio="none"><path d="M22 20H188L178 188Q176 198 166 198H44Q34 198 32 188Z" fill="#b5542f"/><path d="M22 20H188L186 46H24Z" fill="#c9653b"/><ellipse cx="105" cy="20" rx="86" ry="10" fill="#7a3418"/><path d="M40 70Q42 150 50 186" stroke="rgba(255,255,255,0.18)" stroke-width="8" fill="none" stroke-linecap="round"/><path d="M30 110H180M32 140H178" stroke="rgba(0,0,0,0.12)" stroke-width="3"/></svg>`;

export class Sidebar {
  readonly el: HTMLElement;
  readonly sizeSlider: Slider;
  readonly opacitySlider: Slider;
  private brushBtn: HTMLButtonElement;
  private eraserBtn: HTMLButtonElement;
  private pickerBtn: HTMLButtonElement;
  private tool: "brush" | "eraser" = "brush";
  private picker = false;

  constructor(h: SidebarHandlers) {
    const el = document.createElement("div");
    el.className = "sidebar";
    el.innerHTML = `
      <div class="jar" role="group" aria-label="Araç">
        <div class="jar-tools">
          <button class="tool tool-brush" data-t="brush" aria-label="Fırça" title="Fırça">${BRUSH_SVG}<i class="tool-ico">${icons.brush}</i></button>
          <button class="tool tool-eraser" data-t="eraser" aria-label="Silgi" title="Silgi: çiz ya da bölgeye basılı tut">${ERASER_SVG}<i class="tool-ico">${icons.eraser}</i></button>
          <button class="tool tool-picker" data-t="picker" aria-label="Damlalık" title="Damlalık: sayfadan renk seç">${DROPPER_SVG}<i class="tool-ico">${icons.picker}</i></button>
        </div>
        ${JAR_SVG}
        <div class="jar-labels" aria-hidden="true"><span>Fırça</span><span>Silgi</span><span>Damlalık</span></div>
      </div>
      <div class="sliders"></div>`;
    this.el = el;
    this.brushBtn = el.querySelector(".tool-brush")!;
    this.eraserBtn = el.querySelector(".tool-eraser")!;
    this.pickerBtn = el.querySelector(".tool-picker")!;
    this.brushBtn.onclick = () => h.brush();
    this.eraserBtn.onclick = () => h.eraser();
    this.pickerBtn.onclick = () => h.picker();
    this.sizeSlider = new Slider("Kalınlık", 1, 100, (v) => String(v), h.size);
    this.opacitySlider = new Slider("Opaklık", 1, 100, (v) => `%${v}`, h.opacity);
    el.querySelector(".sliders")!.append(this.sizeSlider.el, this.opacitySlider.el);
  }

  setLeftHanded(left: boolean): void {
    this.el.classList.toggle("right", left);
  }

  private sync(): void {
    const brush = this.tool === "brush" && !this.picker;
    const eraser = this.tool === "eraser" && !this.picker;
    const items: [HTMLButtonElement, boolean][] = [
      [this.brushBtn, brush],
      [this.eraserBtn, eraser],
      [this.pickerBtn, this.picker],
    ];
    for (const [b, on] of items) {
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    }
  }

  setTool(t: "brush" | "eraser"): void {
    this.tool = t;
    this.sync();
  }

  setPicker(on: boolean): void {
    this.picker = on;
    this.sync();
  }

  /** Eski arayüzle uyum: silgi açık/kapalı. */
  setEraser(on: boolean): void {
    this.setTool(on ? "eraser" : "brush");
  }

  /** Fırçanın ucu seçili renge boyanır. */
  setColor(hex: string): void {
    this.el.style.setProperty("--tip", hex);
  }

  /** Boyut kaydırıcısının ekran konumu (önizleme kutusu için). */
  sizeAnchor(): DOMRect {
    return this.sizeSlider.el.getBoundingClientRect();
  }
}
