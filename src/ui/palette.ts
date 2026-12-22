/**
 * Mini palet: sayfadaki paletin sürüklenebilir küçük kopyası.
 * Yakınlaşınca sayfadaki palet ekrandan çıktığı için gerekli. Konumu hatırlanır.
 */
import type { PaletteEntry } from "../engine/page";
import { textColorFor } from "../engine/page";
import { rowSplit } from "../engine/layout";

export class MiniPalette {
  readonly el: HTMLElement;
  private buttons: HTMLButtonElement[] = [];
  x = -1;
  y = -1;

  constructor(
    palette: PaletteEntry[],
    onSelect: (i: number) => void,
    private onMoved: (x: number, y: number) => void,
  ) {
    const el = document.createElement("div");
    el.className = "mini-palette";
    el.innerHTML = `<div class="handle" aria-label="Taşı"></div><div class="grid"></div>`;
    const grid = el.querySelector<HTMLElement>(".grid")!;
    const cols = Math.min(10, Math.max(rowSplit(palette.length)[0] / 2, 6));
    grid.style.gridTemplateColumns = `repeat(${Math.ceil(cols)}, 44px)`;
    palette.forEach((p, i) => {
      const b = document.createElement("button");
      b.style.background = p.hex;
      b.style.color = textColorFor(p.hex);
      b.textContent = p.symbol;
      b.setAttribute("aria-label", `Renk ${p.symbol}`);
      b.onclick = () => onSelect(i);
      grid.appendChild(b);
      this.buttons.push(b);
    });
    this.el = el;
    this.setupDrag(el.querySelector(".handle")!);
  }

  private setupDrag(handle: HTMLElement): void {
    let id = -1;
    let ox = 0;
    let oy = 0;
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      id = e.pointerId;
      handle.setPointerCapture(id);
      const r = this.el.getBoundingClientRect();
      ox = e.clientX - r.left;
      oy = e.clientY - r.top;
    });
    handle.addEventListener("pointermove", (e) => {
      if (e.pointerId !== id) return;
      this.place(e.clientX - ox, e.clientY - oy);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      this.onMoved(this.x, this.y);
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  place(x: number, y: number): void {
    const parent = this.el.parentElement;
    const pw = parent?.clientWidth ?? window.innerWidth;
    const ph = parent?.clientHeight ?? window.innerHeight;
    const w = this.el.offsetWidth || 300;
    const h = this.el.offsetHeight || 200;
    this.x = Math.round(Math.min(Math.max(0, x), Math.max(0, pw - w)));
    this.y = Math.round(Math.min(Math.max(56, y), Math.max(56, ph - h)));
    this.el.style.left = this.x + "px";
    this.el.style.top = this.y + "px";
  }

  update(selected: number, done: (i: number) => boolean): void {
    this.buttons.forEach((b, i) => {
      b.classList.toggle("sel", i === selected);
      b.classList.toggle("done", done(i));
    });
  }
}
