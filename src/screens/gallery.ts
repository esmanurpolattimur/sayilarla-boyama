/**
 * Galeri: ilk kart "Fotoğrafını boya"; kullanıcının sayfaları "Fotoğraflarım" altında, sonra hazır sayfalar.
 * Kartlarda küçük resim, başlık, renk sayısı ve yüzde. Menü: devam et, baştan başla, PNG kaydet;
 * kullanıcı sayfalarında ayrıca yeniden adlandır ve sil.
 */
import { fetchIndex, type PageIndexEntry } from "../engine/page";
import { deleteSave, deleteUserPage, getRawSave, getSaveSummary, listUserPages, renameUserPage } from "../storage/db";
import { confirmDialog, promptDialog, showDialog, toast } from "../ui/dialog";
import { saveToDevice } from "../ui/save";
import { icons } from "../ui/icons";

export interface GalleryOptions {
  open(id: string): void;
  importPhoto(file: File): void;
}

interface CardEntry {
  id: string;
  title: string;
  colors: number;
  thumb: string | Blob; // hazır sayfada adres, kullanıcı sayfasında blob
  user: boolean;
}

export class Gallery {
  readonly el: HTMLElement;
  private urls: string[] = [];
  private loadSeq = 0;

  constructor(
    private parent: HTMLElement,
    private opts: GalleryOptions,
  ) {
    this.el = document.createElement("div");
    this.el.className = "gallery";
    this.el.innerHTML = `<h1>Sayılarla Boyama</h1>
      <h2>Fotoğraflarım</h2><div class="grid user-grid"></div>
      <h2>Hazır sayfalar</h2><div class="grid ready-grid"></div>`;
    parent.appendChild(this.el);
    void this.load();
  }

  private photoCard(): HTMLElement {
    const card = document.createElement("div");
    card.className = "card photo-card";
    card.innerHTML = `
      <label class="open photo-open">
        <input type="file" accept="image/*" class="visually-hidden" aria-label="Fotoğrafını boya: fotoğraf seç"/>
        <span class="photo-icon">${icons.photo}</span>
        <span class="photo-title">Fotoğrafını boya</span>
        <span class="photo-sub">Kendi fotoğrafından numaralı sayfa</span>
      </label>`;
    const input = card.querySelector<HTMLInputElement>("input")!;
    input.onchange = () => {
      const f = input.files?.[0];
      input.value = "";
      if (f) this.opts.importPhoto(f);
    };
    return card;
  }

  private async load(): Promise<void> {
    const seq = ++this.loadSeq;
    const userGrid = this.el.querySelector<HTMLElement>(".user-grid")!;
    const readyGrid = this.el.querySelector<HTMLElement>(".ready-grid")!;
    userGrid.replaceChildren(this.photoCard());
    readyGrid.replaceChildren();
    const users = await listUserPages();
    for (const u of users) {
      const card = await this.card({ id: u.id, title: u.page.title, colors: u.page.palette.length, thumb: u.thumb, user: true });
      if (seq !== this.loadSeq) return;
      userGrid.appendChild(card);
    }
    let pages: PageIndexEntry[];
    try {
      pages = await fetchIndex();
    } catch (e) {
      readyGrid.innerHTML = `<p class="empty-note">Sayfa listesi yüklenemedi. İnternet bağlantını kontrol et.</p>`;
      console.error(e);
      return;
    }
    if (!pages.length) readyGrid.innerHTML = `<p class="empty-note">Henüz sayfa yok.</p>`;
    for (const p of pages) {
      const thumb = new URL(`./pages/${encodeURIComponent(p.id)}/thumb.png`, document.baseURI).href;
      const card = await this.card({ id: p.id, title: p.title, colors: p.colors, thumb, user: false });
      if (seq !== this.loadSeq) return;
      readyGrid.appendChild(card);
    }
  }

  private blobUrl(b: Blob): string {
    const u = URL.createObjectURL(b);
    this.urls.push(u);
    return u;
  }

  private async card(p: CardEntry): Promise<HTMLElement> {
    const save = await getSaveSummary(p.id);
    const card = document.createElement("div");
    card.className = "card";
    // başlanmış sayfada kullanıcının kendi boyaması
    const thumbUrl = save?.thumb ? this.blobUrl(save.thumb) : typeof p.thumb === "string" ? p.thumb : this.blobUrl(p.thumb);
    const pct = save ? save.percent : 0;
    card.innerHTML = `
      <button class="open" aria-label="${esc(p.title)} sayfasını aç"><img class="thumb${p.user ? " fit" : ""}" alt="" src="${thumbUrl}" loading="lazy"/></button>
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

  private menu(card: HTMLElement, p: CardEntry, started: boolean): void {
    this.el.querySelector(".popup-menu")?.remove();
    const m = document.createElement("div");
    m.className = "popup-menu";
    m.setAttribute("role", "menu");
    m.innerHTML = `
      <button data-a="open" role="menuitem">${started ? "Devam et" : "Başla"}</button>
      ${started ? `<button data-a="restart" role="menuitem" class="danger">Baştan başla</button>` : ""}
      ${started ? `<button data-a="png" role="menuitem">PNG olarak kaydet</button>` : ""}
      ${p.user ? `<button data-a="rename" role="menuitem">Yeniden adlandır</button>` : ""}
      ${p.user ? `<button data-a="delete" role="menuitem" class="danger">Sil</button>` : ""}`;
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
      if (a === "rename") {
        const t = await promptDialog(this.parent, "Sayfanın yeni adı:", p.title, "Kaydet");
        if (t && t !== p.title) {
          await renameUserPage(p.id, t).catch(() => toast(this.parent, "Ad değiştirilemedi."));
          this.refresh();
        }
      }
      if (a === "delete") {
        if (await confirmDialog(this.parent, `"${p.title}" ve üzerindeki boyama kalıcı olarak silinecek. Silinsin mi?`, "Sil")) {
          await deleteUserPage(p.id).catch(() => toast(this.parent, "Silinemedi."));
          this.refresh();
        }
      }
    };
  }

  private async exportPng(p: CardEntry): Promise<void> {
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
      if (blob) await saveToDevice(this.parent, blob, `${p.id}.png`);
    } catch {
      void showDialog(this.parent, "Kayıt bozuk olduğu için görsel kaydedilemedi.", [{ label: "Tamam", value: "ok" }]);
    }
  }

  refresh(): void {
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls = [];
    void this.load();
  }

  destroy(): void {
    this.loadSeq++;
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.el.remove();
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
