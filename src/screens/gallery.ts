/**
 * Galeri (müze salonu): duvarda çerçeveli sayfalar yatay dizilir, salon kaydırılarak gezilir.
 * İlk sırada şövale "Fotoğrafını boya"; en son boyanan sayfa "Devam et" levhasıyla büyük çerçevede;
 * sonra kullanıcının sayfaları "Fotoğraflarım", ardından hazır sayfalar. Telefonda dikey akar.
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
  private frameIdx = 0;
  private loadSeq = 0;

  constructor(
    private parent: HTMLElement,
    private opts: GalleryOptions,
  ) {
    this.el = document.createElement("div");
    this.el.className = "gallery";
    this.el.innerHTML = `
      <div class="room" aria-hidden="true">
        <div class="wall"></div><div class="wainscot"></div><div class="floor"></div>
        <div class="beam b1"></div><div class="beam b2"></div><div class="beam b3"></div>
      </div>
      <header class="hall-bar"><h1>Atölye <span>Sayılarla Boyama</span></h1></header>
      <div class="hall" tabindex="-1">
        <div class="track">
          <div class="wing photo-wing"></div>
          <div class="wing hero-wing"></div>
          <div class="wing user-wing"><h2 class="wing-sign" hidden>Fotoğraflarım</h2><div class="grid user-grid"></div></div>
          <div class="wing ready-wing"><h2 class="wing-sign">Hazır sayfalar</h2><div class="grid ready-grid"></div></div>
        </div>
      </div>
      <div class="hall-nav">
        <button class="nav-btn" data-d="-1" aria-label="Önceki duvar">${icons.back}</button>
        <span>Kaydır, salonda dolaş</span>
        <button class="nav-btn next" data-d="1" aria-label="Sonraki duvar">${icons.back}</button>
      </div>`;
    parent.appendChild(this.el);
    const hall = this.el.querySelector<HTMLElement>(".hall")!;
    this.el.querySelector(".hall-nav")!.addEventListener("click", (e) => {
      const d = Number((e.target as HTMLElement).closest<HTMLElement>(".nav-btn")?.dataset.d ?? 0);
      if (d) hall.scrollBy({ left: d * hall.clientWidth * 0.8, behavior: "smooth" });
    });
    // fare tekerleği salonda yatay gezdirir
    hall.addEventListener(
      "wheel",
      (e) => {
        if (hall.scrollWidth <= hall.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        hall.scrollLeft += e.deltaY;
        e.preventDefault();
      },
      { passive: false },
    );
    void this.load();
  }

  private photoCard(): HTMLElement {
    const card = document.createElement("div");
    card.className = "card photo-card";
    card.innerHTML = `
      <label class="open photo-open">
        <input type="file" accept="image/*" class="visually-hidden" aria-label="Fotoğrafını boya: fotoğraf seç"/>
        <span class="easel" aria-hidden="true"><i class="leg l"></i><i class="leg r"></i><i class="leg b"></i><i class="ledge"></i></span>
        <span class="canvas-blank">
          <span class="photo-icon">${icons.photo}</span>
          <span class="photo-title">Fotoğrafını boya</span>
          <span class="photo-sub">Kendi fotoğrafından numaralı sayfa</span>
        </span>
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
    const heroWing = this.el.querySelector<HTMLElement>(".hero-wing")!;
    const userSign = this.el.querySelector<HTMLElement>(".user-wing .wing-sign")!;
    this.el.querySelector(".photo-wing")!.replaceChildren(this.photoCard());
    userGrid.replaceChildren();
    readyGrid.replaceChildren();
    heroWing.replaceChildren();
    this.heroAt = 0;
    const users = await listUserPages();
    userSign.hidden = !users.length;
    for (const u of users) {
      const card = await this.card({ id: u.id, title: u.page.title, colors: u.page.palette.length, thumb: u.thumb, user: true });
      if (seq !== this.loadSeq) return;
      userGrid.appendChild(card);
    }
    this.placeHero(heroWing);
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
      this.placeHero(heroWing);
    }
    userSign.hidden = !userGrid.children.length;
  }

  private heroAt = 0;

  /** En son boyanan, bitmemiş sayfa "Devam et" levhasıyla salonun başındaki büyük çerçeveye geçer. */
  private placeHero(wing: HTMLElement): void {
    let best: HTMLElement | null = null;
    for (const c of this.el.querySelectorAll<HTMLElement>(".card[data-updated]")) {
      const t = Number(c.dataset.updated);
      if (t > this.heroAt && (!best || t > Number(best.dataset.updated))) best = c;
    }
    if (!best) return;
    const old = wing.firstElementChild as HTMLElement | null;
    if (old) {
      old.classList.remove("hero");
      this.el.querySelector<HTMLElement>(old.dataset.user ? ".user-grid" : ".ready-grid")!.appendChild(old);
    }
    this.heroAt = Number(best.dataset.updated);
    best.classList.add("hero");
    wing.appendChild(best);
  }

  private blobUrl(b: Blob): string {
    const u = URL.createObjectURL(b);
    this.urls.push(u);
    return u;
  }

  private async card(p: CardEntry): Promise<HTMLElement> {
    const save = await getSaveSummary(p.id);
    const card = document.createElement("div");
    card.className = `card frame-${FRAMES[this.frameIdx++ % FRAMES.length]}`;
    if (p.user) card.dataset.user = "1";
    if (save && save.percent < 100 && save.updatedAt) card.dataset.updated = String(save.updatedAt);
    // başlanmış sayfada kullanıcının kendi boyaması
    const thumbUrl = save?.thumb ? this.blobUrl(save.thumb) : typeof p.thumb === "string" ? p.thumb : this.blobUrl(p.thumb);
    const pct = save ? save.percent : 0;
    card.innerHTML = `
      <button class="open" aria-label="${esc(p.title)} sayfasını aç"><span class="frame"><span class="mat"><img class="thumb${p.user ? " fit" : ""}" alt="" src="${thumbUrl}" loading="lazy"/></span></span></button>
      <div class="meta">
        <span class="ribbon">Devam et</span>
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
    this.frameIdx = 0;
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

const FRAMES = ["gold", "walnut", "black", "gold", "walnut"];

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
