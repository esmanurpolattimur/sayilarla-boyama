/**
 * Kendi fotoğrafını boyama (bölüm 4A): fotoğraf seç -> kırp -> zorluk -> önizleme / ince ayar -> boyamaya başla.
 * Fotoğraf cihazdan çıkmaz; işlem Web Worker'da (pakete gömülü, ağ isteği yok) yapılır.
 */
import type { PageJson } from "../engine/page";
import { DIFFICULTIES, OUT_SIZES, PHOTO_KMEANS, PREVIEW_LONG, scaledSize, WORK_LONG, type Difficulty, type Orientation } from "../pipeline/photo";
import type { WorkerRequest, WorkerResponse } from "../pipeline/worker";
import BuildWorker from "../pipeline/worker?worker&inline";
import { newUserPageId, putUserPage, StorageFullError } from "../storage/db";
import { showDialog } from "../ui/dialog";

export interface ImportOptions {
  /** Sayfa kaydedildi, editörde aç. */
  done(id: string): void;
  cancel(): void;
}

const SOURCE_LONG = 2400; // açılır açılmaz küçültülen kopya
const SMALL_PHOTO = 600;

export class UnsupportedImageError extends Error {}

/** Dosyayı açar (EXIF yönü tarayıcıca uygulanır), hemen küçültür; tam çözünürlüklü kopya tutulmaz. */
export async function decodePhoto(file: Blob, maxLong = SOURCE_LONG): Promise<{ canvas: HTMLCanvasElement; origW: number; origH: number }> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
  } catch {
    throw new UnsupportedImageError("Bu biçim desteklenmiyor, JPG veya PNG dene.");
  } finally {
    URL.revokeObjectURL(url);
  }
  const origW = img.naturalWidth, origH = img.naturalHeight;
  if (!origW || !origH) throw new UnsupportedImageError("Bu biçim desteklenmiyor, JPG veya PNG dene.");
  const s = Math.min(1, maxLong / Math.max(origW, origH));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(origW * s));
  canvas.height = Math.max(1, Math.round(origH * s));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.src = ""; // tam çözünürlüklü görüntüyü bırak
  return { canvas, origW, origH };
}

/** Kırpma durumu: döndürülmüş görsel uzayında merkez (ux, uy), yakınlaştırma z >= 1, 90° adımlı dönüş. */
interface CropState {
  rot: number;
  z: number;
  ux: number;
  uy: number;
}

class Cropper {
  state: CropState = { rot: 0, z: 1, ux: 0, uy: 0 };
  constructor(
    public src: HTMLCanvasElement,
    public orientation: Orientation,
  ) {
    this.reset();
  }
  get rotW(): number { return this.state.rot % 2 ? this.src.height : this.src.width; }
  get rotH(): number { return this.state.rot % 2 ? this.src.width : this.src.height; }
  get aspect(): number { const [w, h] = OUT_SIZES[this.orientation]; return w / h; }
  /** Kırpma dikdörtgeninin (döndürülmüş görsel pikseli) boyu. */
  cropSize(): [number, number] {
    const w0 = Math.min(this.rotW, this.rotH * this.aspect);
    return [w0 / this.state.z, w0 / this.aspect / this.state.z];
  }
  reset(): void {
    this.state.z = 1;
    this.state.ux = this.rotW / 2;
    this.state.uy = this.rotH / 2;
  }
  clamp(): void {
    this.state.z = Math.min(8, Math.max(1, this.state.z));
    const [cw, ch] = this.cropSize();
    this.state.ux = Math.min(this.rotW - cw / 2, Math.max(cw / 2, this.state.ux));
    this.state.uy = Math.min(this.rotH - ch / 2, Math.max(ch / 2, this.state.uy));
  }
  /** Görseli, kırpma merkezi (cx, cy) noktasına ve k ölçeğine gelecek şekilde çizer. */
  draw(ctx: CanvasRenderingContext2D, cx: number, cy: number, k: number): void {
    const { rot, ux, uy } = this.state;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    ctx.translate(-ux + this.rotW / 2, -uy + this.rotH / 2);
    ctx.rotate((rot * Math.PI) / 2);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.src, -this.src.width / 2, -this.src.height / 2);
    ctx.restore();
  }
  /** Kırpılmış alanı w x h RGB olarak verir. */
  extract(w: number, h: number): Uint8Array {
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    const [cw] = this.cropSize();
    this.draw(ctx, w / 2, h / 2, w / cw);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
      rgb[j] = rgba[i];
      rgb[j + 1] = rgba[i + 1];
      rgb[j + 2] = rgba[i + 2];
    }
    return rgb;
  }
}

/** Tek bir worker işi. cancel() worker'ı sonlandırır; yarım sonuç hiçbir yere ulaşmaz. */
class Job {
  private worker: Worker = new BuildWorker();
  private settled = false;
  readonly result: Promise<WorkerResponse | null>;
  private resolve!: (v: WorkerResponse | null) => void;
  constructor(req: WorkerRequest, onProgress: (f: number, stage: string) => void) {
    this.result = new Promise((res) => (this.resolve = res));
    this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      if (ev.data.type === "progress") onProgress(ev.data.fraction, ev.data.stage);
      else this.finish(ev.data);
    };
    this.worker.onerror = (ev) => this.finish({ type: "error", message: ev.message || "İşlem başarısız." });
    this.worker.postMessage(req, [req.rgb]);
  }
  private finish(v: WorkerResponse | null): void {
    if (this.settled) return;
    this.settled = true;
    this.worker.terminate();
    this.resolve(v);
  }
  cancel(): void {
    this.finish(null);
  }
}

export class ImportScreen {
  readonly el: HTMLElement;
  private cropper!: Cropper;
  private step: "crop" | "settings" = "crop";
  private difficulty: Difficulty = DIFFICULTIES[1];
  private colors = DIFFICULTIES[1].colors;
  private detail = 50;
  private showBlank = false;
  private preview: { page: PageJson; colored: ImageData; lines: ImageData } | null = null;
  private previewJob: Job | null = null;
  private fullJob: Job | null = null;
  private previewTimer = 0;
  private destroyed = false;
  private cleanup: (() => void)[] = [];

  constructor(
    private parent: HTMLElement,
    private opts: ImportOptions,
  ) {
    this.el = document.createElement("div");
    this.el.className = "import";
    this.el.innerHTML = `<div class="import-loading">Fotoğraf açılıyor…</div>`;
    parent.appendChild(this.el);
  }

  /** Dosyayı açar; açılamazsa kullanıcıya söyler ve galeriye döner. */
  async start(file: File): Promise<void> {
    let decoded;
    try {
      decoded = await decodePhoto(file);
    } catch (e) {
      const msg = e instanceof UnsupportedImageError ? e.message : "Fotoğraf açılamadı.";
      await showDialog(this.parent, msg, [{ label: "Tamam", value: "ok" }]);
      this.opts.cancel();
      return;
    }
    if (this.destroyed) return;
    const { canvas, origW, origH } = decoded;
    const orient: Orientation = Math.abs(origW - origH) / Math.max(origW, origH) < 0.08 ? "square" : origW > origH ? "landscape" : "portrait";
    this.cropper = new Cropper(canvas, orient);
    this.renderShell(Math.min(origW, origH) < SMALL_PHOTO ? `Fotoğraf küçük (${origW} × ${origH} px); sayfa bulanık çıkabilir.` : "");
    this.showStep("crop");
  }

  // ------------------------------------------------------------------ iskelet
  private renderShell(warning: string): void {
    this.el.innerHTML = `
      <header class="import-bar">
        <button class="text-btn" data-a="back">Geri</button>
        <div class="import-title"></div>
        <span class="spacer"></span>
        <button class="primary" data-a="next"></button>
      </header>
      <p class="privacy">Fotoğrafın cihazından çıkmaz; sayfa bu cihazda hazırlanır.</p>
      ${warning ? `<p class="warn" role="status">${warning}</p>` : ""}
      <section class="crop-step">
        <div class="crop-stage"><canvas class="crop-canvas" aria-label="Kırpma alanı: sürükle, iki parmakla ya da tekerlekle yakınlaştır"></canvas></div>
        <div class="tool-row">
          <div class="seg" role="group" aria-label="Sayfa yönü">
            <button data-o="portrait">Dikey</button><button data-o="landscape">Yatay</button><button data-o="square">Kare</button>
          </div>
          <button class="secondary" data-a="rotate" aria-label="90 derece döndür">90° döndür</button>
        </div>
      </section>
      <section class="settings-step">
        <div class="preview-wrap">
          <canvas class="preview-canvas" aria-label="Önizleme"></canvas>
          <div class="busy" hidden>
            <div class="bar"><span></span></div>
            <div class="busy-row"><span class="stage"></span><button class="secondary" data-a="cancel">İptal</button></div>
          </div>
        </div>
        <div class="settings">
          <div class="seg" role="group" aria-label="Önizleme">
            <button data-v="colored">Boyanmış hâli</button><button data-v="blank">Boş sayfa</button>
          </div>
          <div class="stats" aria-live="polite"></div>
          <div class="chips"></div>
          <div class="seg" role="group" aria-label="Zorluk">
            ${DIFFICULTIES.map((d) => `<button data-d="${d.id}">${d.label}</button>`).join("")}
          </div>
          <label class="range">Renk sayısı <output class="c-out"></output>
            <input type="range" class="c-in" min="6" max="37" step="1"/></label>
          <label class="range">Ayrıntı <output class="d-out"></output>
            <input type="range" class="d-in" min="0" max="100" step="5"/></label>
        </div>
      </section>`;
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!;
    q<HTMLButtonElement>("[data-a=back]").onclick = () => (this.step === "crop" ? this.exit() : this.showStep("crop"));
    q<HTMLButtonElement>("[data-a=next]").onclick = () => (this.step === "crop" ? this.showStep("settings") : void this.startFull());
    q<HTMLButtonElement>("[data-a=rotate]").onclick = () => {
      this.cropper.state.rot = (this.cropper.state.rot + 1) % 4;
      this.cropper.reset();
      this.drawCrop();
    };
    q<HTMLButtonElement>("[data-a=cancel]").onclick = () => this.cancelJobs();
    this.el.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => {
      b.onclick = () => {
        this.cropper.orientation = b.dataset.o as Orientation;
        this.cropper.clamp();
        this.syncButtons();
        this.drawCrop();
      };
    });
    this.el.querySelectorAll<HTMLButtonElement>("[data-v]").forEach((b) => {
      b.onclick = () => {
        this.showBlank = b.dataset.v === "blank";
        this.syncButtons();
        this.drawPreview();
      };
    });
    this.el.querySelectorAll<HTMLButtonElement>("[data-d]").forEach((b) => {
      b.onclick = () => {
        this.difficulty = DIFFICULTIES.find((d) => d.id === b.dataset.d)!;
        this.colors = this.difficulty.colors;
        this.syncButtons();
        this.schedulePreview(0);
      };
    });
    const cIn = q<HTMLInputElement>(".c-in"), dIn = q<HTMLInputElement>(".d-in");
    cIn.oninput = () => {
      this.colors = Number(cIn.value);
      this.syncButtons();
      this.schedulePreview();
    };
    dIn.oninput = () => {
      this.detail = Number(dIn.value);
      this.syncButtons();
      this.schedulePreview();
    };
    this.bindCropGestures(q<HTMLCanvasElement>(".crop-canvas"));
    const ro = new ResizeObserver(() => (this.step === "crop" ? this.drawCrop() : this.drawPreview()));
    ro.observe(this.el);
    this.cleanup.push(() => ro.disconnect());
    this.syncButtons();
  }

  private syncButtons(): void {
    const sel = (attr: string, v: string) =>
      this.el.querySelectorAll<HTMLButtonElement>(`[${attr}]`).forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute(attr) === v)));
    sel("data-o", this.cropper.orientation);
    sel("data-v", this.showBlank ? "blank" : "colored");
    sel("data-d", this.difficulty.id);
    const cIn = this.el.querySelector<HTMLInputElement>(".c-in")!, dIn = this.el.querySelector<HTMLInputElement>(".d-in")!;
    cIn.value = String(this.colors);
    dIn.value = String(this.detail);
    this.el.querySelector(".c-out")!.textContent = String(this.colors);
    this.el.querySelector(".d-out")!.textContent = `%${this.detail}`;
  }

  private showStep(step: "crop" | "settings"): void {
    this.step = step;
    this.el.dataset.step = step;
    this.el.querySelector(".import-title")!.textContent = step === "crop" ? "Kırp" : "Zorluk ve önizleme";
    this.el.querySelector("[data-a=next]")!.textContent = step === "crop" ? "Devam" : "Boyamaya başla";
    if (step === "crop") {
      this.cancelJobs();
      this.preview = null;
      requestAnimationFrame(() => this.drawCrop());
    } else {
      this.schedulePreview(0);
    }
  }

  // ------------------------------------------------------------------ kırpma
  private frameRect(cv: HTMLCanvasElement): { x: number; y: number; w: number; h: number } {
    const pad = 24;
    const W = cv.clientWidth - 2 * pad, H = cv.clientHeight - 2 * pad;
    const a = this.cropper.aspect;
    const w = Math.max(10, Math.min(W, H * a));
    const h = w / a;
    return { x: (cv.clientWidth - w) / 2, y: (cv.clientHeight - h) / 2, w, h };
  }

  private drawCrop(): void {
    if (this.step !== "crop" || !this.cropper) return;
    const cv = this.el.querySelector<HTMLCanvasElement>(".crop-canvas");
    if (!cv || !cv.clientWidth) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(cv.clientWidth * dpr);
    cv.height = Math.round(cv.clientHeight * dpr);
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
    this.cropper.clamp();
    const f = this.frameRect(cv);
    const [cw] = this.cropper.cropSize();
    this.cropper.draw(ctx, f.x + f.w / 2, f.y + f.h / 2, f.w / cw);
    // çerçeve dışını karart
    ctx.fillStyle = "rgba(20,20,22,0.72)";
    ctx.beginPath();
    ctx.rect(0, 0, cv.clientWidth, cv.clientHeight);
    ctx.rect(f.x, f.y, f.w, f.h);
    ctx.fill("evenodd");
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.strokeRect(f.x, f.y, f.w, f.h);
  }

  private bindCropGestures(cv: HTMLCanvasElement): void {
    const pts = new Map<number, { x: number; y: number }>();
    let last: { cx: number; cy: number; d: number } | null = null;
    const k = () => {
      const f = this.frameRect(cv);
      return f.w / this.cropper.cropSize()[0];
    };
    const summary = () => {
      const a = [...pts.values()];
      const cx = a.reduce((s, p) => s + p.x, 0) / a.length;
      const cy = a.reduce((s, p) => s + p.y, 0) / a.length;
      const d = a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0;
      return { cx, cy, d };
    };
    cv.addEventListener("pointerdown", (e) => {
      cv.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      last = summary();
    });
    cv.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId) || !last) return;
      pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      const now = summary();
      const s = this.cropper.state;
      const kk = k();
      s.ux -= (now.cx - last.cx) / kk;
      s.uy -= (now.cy - last.cy) / kk;
      if (now.d > 0 && last.d > 0) s.z *= now.d / last.d;
      last = now;
      this.drawCrop();
    });
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      last = pts.size ? summary() : null;
    };
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    cv.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.cropper.state.z *= Math.exp(-e.deltaY * 0.0015);
        this.drawCrop();
      },
      { passive: false },
    );
  }

  // ------------------------------------------------------------------ önizleme
  private schedulePreview(delay = 250): void {
    clearTimeout(this.previewTimer);
    this.previewJob?.cancel(); // yeni ayar gelince süren önizleme iptal
    this.previewTimer = window.setTimeout(() => void this.runPreview(), delay);
  }

  private request(kind: "preview" | "full", long: number, id: string, title: string): WorkerRequest {
    const o = this.cropper.orientation;
    const [ww, wh] = scaledSize(o, long);
    const [ow, oh] = OUT_SIZES[o];
    const rgb = this.cropper.extract(ww, wh);
    const d = this.difficulty;
    // önizlemede çıktı = çalışma kopyası; min. alan ölçeğin karesiyle küçülür
    const outW = kind === "full" ? ow : ww, outH = kind === "full" ? oh : wh;
    const s2 = (Math.max(outW, outH) / Math.max(ow, oh)) ** 2;
    return {
      kind,
      rgb: rgb.buffer as ArrayBuffer,
      width: ww,
      height: wh,
      opts: {
        id,
        title,
        colors: this.colors,
        minArea: Math.max(1, d.minArea * s2),
        photo: { detail: this.detail, outWidth: outW, outHeight: outH, maxRegions: d.maxRegions, fullLong: Math.max(ow, oh) },
        ...PHOTO_KMEANS,
      },
    };
  }

  private async runPreview(): Promise<void> {
    if (this.step !== "settings" || this.destroyed) return;
    const job = new Job(this.request("preview", PREVIEW_LONG, "onizleme", "Önizleme"), (f, s) => this.setBusy(f, s));
    this.previewJob = job;
    this.setBusy(0, "Önizleme hazırlanıyor");
    const res = await job.result;
    if (this.previewJob !== job) return; // yerine yenisi geldi
    this.previewJob = null;
    this.setBusy(null);
    if (!res) return;
    if (res.type === "error") {
      void showDialog(this.parent, `Önizleme hazırlanamadı: ${res.message}`, [{ label: "Tamam", value: "ok" }]);
      return;
    }
    if (res.type !== "preview") return;
    const { width: w, height: h } = res.page;
    this.preview = {
      page: res.page,
      colored: new ImageData(new Uint8ClampedArray(res.colored), w, h),
      lines: new ImageData(new Uint8ClampedArray(res.lines), w, h),
    };
    this.drawPreview();
  }

  private drawPreview(): void {
    const cv = this.el.querySelector<HTMLCanvasElement>(".preview-canvas");
    if (!cv || this.step !== "settings") return;
    const stats = this.el.querySelector(".stats")!;
    const chips = this.el.querySelector(".chips")!;
    if (!this.preview) {
      stats.textContent = "";
      chips.innerHTML = "";
      return;
    }
    const { page, colored, lines } = this.preview;
    cv.width = page.width;
    cv.height = page.height;
    const ctx = cv.getContext("2d")!;
    if (this.showBlank) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, page.width, page.height);
      const tmp = document.createElement("canvas");
      tmp.width = page.width;
      tmp.height = page.height;
      tmp.getContext("2d")!.putImageData(lines, 0, 0);
      ctx.drawImage(tmp, 0, 0);
      // semboller: önizleme ölçeğinde okunabilenler
      ctx.fillStyle = "#2A2A2A";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const r of page.regions) {
        const size = Math.min(r.label.size, 14);
        if (size < 4) continue;
        ctx.font = `${size}px system-ui, sans-serif`;
        ctx.fillText(page.palette[r.color].symbol, r.label.x + 0.5, r.label.y + 0.5);
      }
    } else ctx.putImageData(colored, 0, 0);
    stats.textContent = `${page.palette.length} renk · ${page.regions.length} bölge`;
    chips.innerHTML = page.palette.map((p) => `<span class="chip" style="background:${p.hex}" title="${p.symbol}"></span>`).join("");
  }

  private setBusy(fraction: number | null, stage = ""): void {
    const busy = this.el.querySelector<HTMLElement>(".busy");
    if (!busy) return;
    busy.hidden = fraction === null;
    if (fraction !== null) {
      busy.querySelector<HTMLElement>(".bar span")!.style.width = `${Math.round(fraction * 100)}%`;
      busy.querySelector(".stage")!.textContent = stage;
    }
    this.el.querySelector<HTMLButtonElement>("[data-a=next]")!.disabled = !!this.fullJob;
  }

  private cancelJobs(): void {
    clearTimeout(this.previewTimer);
    this.previewJob?.cancel();
    this.previewJob = null;
    this.fullJob?.cancel();
    this.fullJob = null;
    this.setBusy(null);
  }

  // ------------------------------------------------------------------ tam sayfa
  private async startFull(): Promise<void> {
    if (this.fullJob) return;
    clearTimeout(this.previewTimer);
    this.previewJob?.cancel();
    this.previewJob = null;
    const id = newUserPageId();
    const title = `Fotoğrafım · ${new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}`;
    const t0 = performance.now();
    const job = new Job(this.request("full", WORK_LONG, id, title), (f, s) => this.setBusy(f, s));
    this.fullJob = job;
    this.setBusy(0, "Sayfa hazırlanıyor");
    const res = await job.result;
    if (this.fullJob !== job) return; // iptal edildi: hiçbir şey kaydedilmez
    this.fullJob = null;
    this.setBusy(null);
    if (!res) return;
    if (res.type === "error") {
      void showDialog(this.parent, `Sayfa hazırlanamadı: ${res.message}`, [{ label: "Tamam", value: "ok" }]);
      return;
    }
    if (res.type !== "full") return;
    console.info(`[fotoğraf] tam sayfa ${Math.round(performance.now() - t0)} ms, ${res.page.regions.length} bölge`);
    try {
      await putUserPage({ id, page: res.page, regions: res.regions, lines: res.lines, thumb: res.thumb, createdAt: Date.now() });
    } catch (e) {
      const msg =
        e instanceof StorageFullError
          ? "Cihazda yer kalmadı, sayfa kaydedilmedi. Galeriden kullanmadığın sayfaları silip yeniden dene."
          : "Sayfa kaydedilemedi.";
      void showDialog(this.parent, msg, [{ label: "Tamam", value: "ok" }]);
      return;
    }
    if (!this.destroyed) this.opts.done(id);
  }

  private exit(): void {
    this.opts.cancel();
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelJobs();
    this.cleanup.forEach((f) => f());
    this.el.remove();
  }
}
