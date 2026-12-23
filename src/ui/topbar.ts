/**
 * Atölye çerçevesi.
 *  - Üst şerit: galeriye dönüş, pirinç levhada sayfa adı, palet gizle/göster, görünüm ayarları.
 *  - Masa sütunu (tablette sağda, telefonda altta): sıradaki boş bölge, geri al, yinele;
 *    boya izi şeklinde ilerleme; seçili rengin tüpü (bölgeye sürükle bırak); ahşap palet.
 */
import { icons } from "./icons";

export interface TopbarHandlers {
  gallery(): void;
  toggleSettings(anchor: HTMLElement): void;
  toggleMiniPalette(): void;
  nextGap(): void;
  undo(): void;
  redo(): void;
  /** Renk tüpü tuvaldeki bir bölgeye sürüklenip bırakıldı (ekran istemci koordinatı). */
  dropColor(clientX: number, clientY: number): void;
}

export class Topbar {
  /** Üst şerit. */
  readonly el: HTMLElement;
  /** Masa sütunu. */
  readonly desk: HTMLElement;
  /** Ahşap paletin yerleştiği kap. */
  readonly paletteHost: HTMLElement;
  private pctEl: HTMLElement;
  private progEl: HTMLElement;
  private miniBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;
  private tube: HTMLElement;
  private tubeSym: HTMLElement;
  private tubeSub: HTMLElement;
  private color = "#000";

  constructor(h: TopbarHandlers, canvas: HTMLCanvasElement) {
    const el = document.createElement("div");
    el.className = "topbar";
    el.innerHTML = `
      <button class="back-btn" data-a="gallery" aria-label="Galeriye dön">${icons.back}<span>Galeri</span></button>
      <div class="plaque" aria-live="off"><span class="plaque-title"></span></div>
      <div class="spacer"></div>
      <button class="icon-btn" data-a="mini" title="Paleti gizle / göster" aria-label="Paleti gizle ya da göster">${icons.palette}</button>
      <button class="icon-btn" data-a="settings" title="Görünüm ayarları" aria-label="Görünüm ayarları">${icons.view}</button>`;
    this.el = el;
    const desk = document.createElement("div");
    desk.className = "desk";
    desk.innerHTML = `
      <div class="desk-actions">
        <button class="knob-btn" data-a="gap" title="Sıradaki boş bölge" aria-label="Sıradaki boş bölge">${icons.target}</button>
        <button class="knob-btn" data-a="undo" title="Geri al" aria-label="Geri al">${icons.undo}</button>
        <button class="knob-btn" data-a="redo" title="Yinele" aria-label="Yinele">${icons.redo}</button>
      </div>
      <div class="progress" aria-hidden="true">
        <svg viewBox="0 0 200 16" preserveAspectRatio="none"><path class="prog-bg" d="M4 9C40 5 80 11 120 7S180 9 196 8"/><path class="prog-fg" d="M4 9C40 5 80 11 120 7S180 9 196 8" pathLength="100"/></svg>
        <span class="pct" aria-live="polite">%0</span>
      </div>
      <div class="tube" title="Seçili renk: tüpü bir bölgeye sürükle" aria-label="Seçili renk">
        <svg class="tube-body" viewBox="0 0 120 40" aria-hidden="true"><path d="M8 6H92L104 14V26L92 34H8Q4 34 4 30V10Q4 6 8 6Z" fill="#e9e4da" stroke="#9a9387"/><rect x="104" y="13" width="12" height="14" rx="2" fill="#3a3330"/><rect class="tube-band" x="14" y="6" width="56" height="28"/><path d="M8 6V34M12 6V34" stroke="#b9b2a6" stroke-width="1.5"/></svg>
        <div class="tube-text"><b class="tube-sym"></b><span class="tube-sub"></span></div>
      </div>
      <div class="palette-host"></div>`;
    this.desk = desk;
    this.pctEl = desk.querySelector(".pct")!;
    this.progEl = desk.querySelector(".prog-fg")!;
    this.miniBtn = el.querySelector('[data-a="mini"]')!;
    this.undoBtn = desk.querySelector('[data-a="undo"]')!;
    this.redoBtn = desk.querySelector('[data-a="redo"]')!;
    this.tube = desk.querySelector(".tube")!;
    this.tubeSym = desk.querySelector(".tube-sym")!;
    this.tubeSub = desk.querySelector(".tube-sub")!;
    this.paletteHost = desk.querySelector(".palette-host")!;
    const onClick = (e: Event) => {
      const b = (e.target as HTMLElement).closest("button");
      if (!b) return;
      switch (b.dataset.a) {
        case "gallery":
          h.gallery();
          break;
        case "settings":
          h.toggleSettings(b);
          break;
        case "mini":
          h.toggleMiniPalette();
          break;
        case "gap":
          h.nextGap();
          break;
        case "undo":
          h.undo();
          break;
        case "redo":
          h.redo();
          break;
      }
    };
    el.addEventListener("click", onClick);
    desk.addEventListener("click", onClick);
    this.setupDrag(h, canvas);
  }

  /** Renk tüpünü bölgeye sürükle bırak (ColorDrop benzeri). */
  private setupDrag(h: TopbarHandlers, canvas: HTMLCanvasElement): void {
    let ghost: HTMLElement | null = null;
    let id = -1;
    this.tube.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      id = e.pointerId;
      this.tube.setPointerCapture(id);
      ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.style.background = this.color;
      ghost.style.left = e.clientX + "px";
      ghost.style.top = e.clientY + "px";
      document.body.appendChild(ghost);
    });
    this.tube.addEventListener("pointermove", (e) => {
      if (e.pointerId !== id || !ghost) return;
      ghost.style.left = e.clientX + "px";
      ghost.style.top = e.clientY + "px";
    });
    const end = (e: PointerEvent, drop: boolean) => {
      if (e.pointerId !== id) return;
      id = -1;
      ghost?.remove();
      ghost = null;
      // yalnızca tuvalin açıkta kalan kısmına bırakılınca
      if (drop && document.elementFromPoint(e.clientX, e.clientY) === canvas) h.dropColor(e.clientX, e.clientY);
    };
    this.tube.addEventListener("pointerup", (e) => end(e, true));
    this.tube.addEventListener("pointercancel", (e) => end(e, false));
  }

  setTitle(t: string): void {
    this.el.querySelector(".plaque-title")!.textContent = t;
  }

  setPercent(p: number): void {
    this.pctEl.textContent = `%${p}`;
    this.progEl.style.strokeDasharray = `${p} 100`;
    this.progEl.style.opacity = p > 0 ? "1" : "0";
  }

  setColor(hex: string, symbol: string, remaining: number): void {
    this.color = hex;
    this.tube.style.setProperty("--paint", hex);
    this.tubeSym.textContent = symbol;
    this.tubeSub.textContent = remaining > 0 ? `${remaining} bölge kaldı` : "Bu renk bitti";
  }

  setUndoRedo(canUndo: boolean, canRedo: boolean): void {
    this.undoBtn.disabled = !canUndo;
    this.redoBtn.disabled = !canRedo;
  }

  setMiniOpen(open: boolean): void {
    this.miniBtn.classList.toggle("active", open);
    this.desk.classList.toggle("palette-closed", !open);
  }
}
