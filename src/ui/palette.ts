/**
 * Ahşap palet: sayfadaki paletin dokunması kolay kopyası, her renk parlak bir boya lekesi.
 * Masa sütununda sabit durur (telefonda alttaki tepside yatay kayar). Yakınlaşınca
 * sayfadaki palet ekrandan çıktığı için gerekli.
 */
import type { PaletteEntry } from "../engine/page";
import { textColorFor } from "../engine/page";

export class MiniPalette {
  readonly el: HTMLElement;
  private buttons: HTMLButtonElement[] = [];

  constructor(palette: PaletteEntry[], onSelect: (i: number) => void) {
    const el = document.createElement("div");
    el.className = "wood-palette";
    el.innerHTML = `<div class="grid" role="listbox" aria-label="Renkler"></div>`;
    const grid = el.querySelector<HTMLElement>(".grid")!;
    palette.forEach((p, i) => {
      const b = document.createElement("button");
      b.className = "dab";
      b.style.setProperty("--c", p.hex);
      b.style.color = textColorFor(p.hex);
      b.innerHTML = `<span>${p.symbol}</span>`;
      b.setAttribute("role", "option");
      b.setAttribute("aria-label", `Renk ${p.symbol}`);
      b.onclick = () => onSelect(i);
      grid.appendChild(b);
      this.buttons.push(b);
    });
    this.el = el;
  }

  update(selected: number, done: (i: number) => boolean): void {
    this.buttons.forEach((b, i) => {
      const sel = i === selected;
      b.classList.toggle("sel", sel);
      b.classList.toggle("done", done(i));
      b.setAttribute("aria-selected", String(sel));
    });
  }

  /** Seçili lekeyi görünür alana kaydır (telefonda yatay liste). */
  reveal(i: number): void {
    this.buttons[i]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  button(i: number): HTMLElement | undefined {
    return this.buttons[i];
  }
}
