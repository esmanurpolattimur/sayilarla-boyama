/** Galeri: kartlarda küçük resim, başlık, renk sayısı ve yüzde. Menü: devam et, baştan başla, PNG kaydet. */
import { fetchIndex, type PageIndexEntry } from "../engine/page";
import { deleteSave, getRawSave, getSaveSummary } from "../storage/db";
import { confirmDialog, downloadBlob, showDialog, toast } from "../ui/dialog";
import { icons } from "../ui/icons";

export interface GalleryOptions {
  open(id: string): void;
}

export class Gallery {
  readonly el: HTMLElement;
  private urls: string[] = [];

  constructor(
    private parent: HTMLElement,
    private opts: GalleryOptions,
  ) {
    this.el = document.createElement("div");
    this.el.className = "gallery";
    this.el.innerHTML = `<h1>Sayılarla Boyama</h1><div class="grid"></div>`;
    parent.appendChild(this.el);
    void this.load();
  }

  private async load(): Promise<void> {
    const grid = this.el.querySelector<HTMLElement>(".grid")!;
    let pages: PageIndexEntry[];
    try {
      pages = await fetchIndex();
    } catch (e) {
      grid.innerHTML = `<p class="empty-note">Sayfa listesi yüklenemedi. İnternet bağlantını kontrol et.</p>`;
      console.error(e);
      return;
    }
    if (!pages.length) {
      grid.innerHTML = `<p class="empty-note">Henüz sayfa yok.</p>`;
      return;
    }
    for (const p of pages) grid.appendChild(await this.card(p));
  }

  private async card(p: PageIndexEntry): Promise<HTMLElement> {
    const save = await getSaveSummary(p.id);
    const card = document.createElement("div");
    card.className = "card";
    let thumbUrl = new URL(`./pages/${encodeURIComponent(p.id)}/thumb.png`, document.baseURI).href;
    if (save?.thumb) {
      thumbUrl = URL.createObjectURL(save.thumb); // başlanmış sayfada kullanıcının kendi boyaması
      this.urls.push(thumbUrl);
    }
    const pct = save ? save.percent : 0;
    card.innerHTML = `
      <button class="open" aria-label="${esc(p.title)} sayfasını aç"><img class="thumb" alt="" src="${thumbUrl}" loading="lazy"/></button>
      <div class="meta">
        <div class="grow">
          <div class="title">${esc(p.title)}</div>
          <div class="sub">${p.colors} renk · %${pct}</div>
        </div>
        <button class="menu-btn" aria-label="Menü" aria-haspopup="menu">${icons.more}</button>
      </div>`;
    card.querySelector<HTMLButtonElement>(".open")!.onclick = () => this.opts.open(p.id);
    card.querySelector<HTMLButtonElement>(".menu-btn")!.onclick = (e) => {
      e.stopPropagation();
      this.menu(card, p, !!save);
    };
    return card;
  }

  private menu(card: HTMLElement, p: PageIndexEntry, started: boolean): void {
    this.el.querySelector(".popup-menu")?.remove();
    const m = document.createElement("div");
    m.className = "popup-menu";
    m.setAttribute("role", "menu");
    m.innerHTML = `
      <button data-a="open" role="menuitem">${started ? "Devam et" : "Başla"}</button>
      ${started ? `<button data-a="restart" role="menuitem" class="danger">Baştan başla</button>` : ""}
      ${started ? `<button data-a="png" role="menuitem">PNG olarak kaydet</button>` : ""}`;
    card.appendChild(m);
    const close = (ev: PointerEvent) => {
      if (!m.contains(ev.target as Node)) {
        m.remove();
        window.removeEventListener("pointerdown", close, true);
      }
    };
    window.addEventListener("pointerdown", close, true);
    m.onclick = async (ev) => {
      const a = (ev.target as HTMLElement).closest("button")?.dataset.a;
      m.remove();
      window.removeEventListener("pointerdown", close, true);
      if (a === "open") this.opts.open(p.id);
      if (a === "restart") {
        if (await confirmDialog(this.parent, `"${p.title}" sayfasındaki boyama silinecek. Baştan başlansın mı?`, "Baştan başla")) {
          await deleteSave(p.id);
          this.refresh();
        }
      }
      if (a === "png") await this.exportPng(p);
    };
  }

  private async exportPng(p: PageIndexEntry): Promise<void> {
    try {
      const rec = await getRawSave(p.id);
      if (!rec || !(rec.paint instanceof Blob)) {
        toast(this.parent, "Bu sayfa için kayıt yok.");
        return;
      }
      const bmp = await createImageBitmap(rec.paint);
      const cv = document.createElement("canvas");
      cv.width = bmp.width;
      cv.height = bmp.height;
      const ctx = cv.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(bmp, 0, 0);
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/png"));
      if (blob) downloadBlob(blob, `${p.id}.png`);
    } catch {
      void showDialog(this.parent, "Kayıt bozuk olduğu için görsel kaydedilemedi.", [{ label: "Tamam", value: "ok" }]);
    }
  }

  refresh(): void {
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls = [];
    this.el.querySelector(".grid")!.innerHTML = "";
    void this.load();
  }

  destroy(): void {
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.el.remove();
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
