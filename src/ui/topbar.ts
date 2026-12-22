/** Üst çubuk: solda galeri ve ilerleme yüzdesi; sağda fırça, silgi, görünüm ayarları, renk dairesi. */
import { icons } from "./icons";

export interface TopbarHandlers {
  gallery(): void;
  tool(t: "brush" | "eraser"): void;
  toggleSettings(anchor: HTMLElement): void;
  toggleMiniPalette(): void;
  nextGap(): void;
  /** Renk dairesi bölgeye sürüklenip bırakıldı (ekran istemci koordinatı). */
  dropColor(clientX: number, clientY: number): void;
}

export class Topbar {
  readonly el: HTMLElement;
  private pctEl: HTMLElement;
  private brushBtn: HTMLButtonElement;
  private eraserBtn: HTMLButtonElement;
  private miniBtn: HTMLButtonElement;
  private dot: HTMLElement;
  private dotInner: HTMLElement;
  private color = "#000";

  constructor(h: TopbarHandlers) {
    const el = document.createElement("div");
    el.className = "topbar";
    el.innerHTML = `
      <button class="text-btn" data-a="gallery" aria-label="Galeri">Galeri</button>
      <span class="pct" aria-live="polite">%0</span>
      <button class="icon-btn" data-a="gap" title="Sonraki boşluk" aria-label="Sonraki boşluk">${icons.target}</button>
      <div class="spacer"></div>
      <button class="icon-btn" data-a="mini" title="Mini palet" aria-label="Mini palet">${icons.palette}</button>
      <button class="icon-btn" data-a="brush" title="Fırça" aria-label="Fırça">${icons.brush}</button>
      <button class="icon-btn" data-a="eraser" title="Silgi" aria-label="Silgi">${icons.eraser}</button>
      <button class="icon-btn" data-a="settings" title="Görünüm ayarları" aria-label="Görünüm ayarları">${icons.view}</button>
      <div class="color-dot" title="Seçili renk: bir bölgeye sürükle" aria-label="Seçili renk"><span></span></div>`;
    this.el = el;
    this.pctEl = el.querySelector(".pct")!;
    this.brushBtn = el.querySelector('[data-a="brush"]')!;
    this.eraserBtn = el.querySelector('[data-a="eraser"]')!;
    this.miniBtn = el.querySelector('[data-a="mini"]')!;
    this.dot = el.querySelector(".color-dot")!;
    this.dotInner = this.dot.querySelector("span")!;
    el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (!b) return;
      switch (b.dataset.a) {
        case "gallery":
          h.gallery();
          break;
        case "brush":
          h.tool("brush");
          break;
        case "eraser":
          h.tool("eraser");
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
      }
    });
    this.setupDrag(h);
  }

  /** Renk dairesini bölgeye sürükle bırak (ColorDrop benzeri). */
  private setupDrag(h: TopbarHandlers): void {
    let ghost: HTMLElement | null = null;
    let id = -1;
    this.dot.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      id = e.pointerId;
      this.dot.setPointerCapture(id);
      ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.style.background = this.color;
      ghost.style.left = e.clientX + "px";
      ghost.style.top = e.clientY + "px";
      document.body.appendChild(ghost);
    });
    this.dot.addEventListener("pointermove", (e) => {
      if (e.pointerId !== id || !ghost) return;
      ghost.style.left = e.clientX + "px";
      ghost.style.top = e.clientY + "px";
    });
    const end = (e: PointerEvent, drop: boolean) => {
      if (e.pointerId !== id) return;
      id = -1;
      ghost?.remove();
      ghost = null;
      const r = this.el.getBoundingClientRect();
      if (drop && e.clientY > r.bottom) h.dropColor(e.clientX, e.clientY);
    };
    this.dot.addEventListener("pointerup", (e) => end(e, true));
    this.dot.addEventListener("pointercancel", (e) => end(e, false));
  }

  setPercent(p: number): void {
    this.pctEl.textContent = `%${p}`;
  }

  setTool(t: "brush" | "eraser"): void {
    this.brushBtn.classList.toggle("active", t === "brush");
    this.eraserBtn.classList.toggle("active", t === "eraser");
  }

  setColor(hex: string): void {
    this.color = hex;
    this.dotInner.style.background = hex;
  }

  setMiniOpen(open: boolean): void {
    this.miniBtn.classList.toggle("active", open);
  }
}
