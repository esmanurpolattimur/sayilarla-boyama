/** Editör ekranı: tuval, araçlar, boyama, doldurma, geçmiş, ilerleme, kayıt, bitiş. */
import { Sound } from "../audio/sound";
import { compositeStroke, DEFAULT_SIZE_PCT, sizePctToPx, StrokeRasterizer, type StrokeStyle } from "../engine/brush";
import { fillRegion, regionAt, regionMask, regionRect } from "../engine/fill";
import { History } from "../engine/history";
import { InputController, type StrokePoint } from "../engine/input";
import { boxAt, makeLayout, type SheetLayout } from "../engine/layout";
import { loadPage, type LoadedPage } from "../engine/page";
import { Progress } from "../engine/progress";
import { buildHighlight, Renderer, type FillAnim } from "../engine/renderer";
import { clipRect, type Rect, Surface } from "../engine/surface";
import { clamp, lerpState, Viewport, type Pt, type ViewState } from "../engine/viewport";
import { loadSave, pageSignature, putSave, savePrefs, SaveError, SAVE_FORMAT, type LogEntry, type Prefs } from "../storage/db";
import { pickRecorderMime, playReplay } from "../timelapse/replay";
import { confirmDialog, showDialog, toast } from "../ui/dialog";
import { saveToDevice } from "../ui/save";
import { MiniPalette } from "../ui/palette";
import { Sidebar } from "../ui/sidebar";
import { Topbar } from "../ui/topbar";

const FILL_ANIM_MS = 180;
const SAVE_DELAY_MS = 1000;
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export interface EditorOptions {
  pageId: string;
  prefs: Prefs;
  onExit: () => void;
}

export class Editor {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private topbar!: Topbar;
  private sidebar!: Sidebar;
  private mini: MiniPalette | null = null;
  private settingsEl: HTMLElement | null = null;
  private sizePreview: HTMLElement | null = null;
  private finishEl: HTMLElement | null = null;

  private page!: LoadedPage;
  private layout!: SheetLayout;
  private view!: Viewport;
  private renderer: Renderer;
  private input!: InputController;
  private paint!: HTMLCanvasElement;
  private paintCtx!: CanvasRenderingContext2D;
  private surface!: Surface;
  private history!: History<LogEntry>;
  private progress!: Progress;
  private strokeCanvas!: HTMLCanvasElement;
  private strokeCtx!: CanvasRenderingContext2D;
  private ras: StrokeRasterizer | null = null;
  private strokeStyle: StrokeStyle | null = null;
  private lastStrokePt: StrokePoint | null = null;
  private masks = new Map<number, HTMLCanvasElement>();

  private log: LogEntry[] = [];
  private redoLog: LogEntry[] = [];
  private selected = 0;
  private sizePct = DEFAULT_SIZE_PCT;
  private opacity = 100;
  private tool: "brush" | "eraser" = "brush";
  private picker = false;

  private fillAnim: (FillAnim & { start: number; rect: Rect }) | null = null;
  private flash: { color: number; t: number; start: number } | null = null;
  private viewAnim: { from: ViewState; to: ViewState; start: number; dur: number } | null = null;
  private highlight: HTMLCanvasElement | null = null;
  private linesAlpha = 1;
  private finishAnim: { start: number } | null = null;
  private finished = false;

  private raf = 0;
  private saveTimer = 0;
  private saving: Promise<void> = Promise.resolve();
  private dirtySinceSave = false;
  private destroyed = false;
  private sound = new Sound();
  private ro: ResizeObserver | null = null;

  private constructor(
    parent: HTMLElement,
    private opts: EditorOptions,
  ) {
    this.root = document.createElement("div");
    this.root.className = "editor";
    this.canvas = document.createElement("canvas");
    this.canvas.className = "main";
    this.root.appendChild(this.canvas);
    parent.appendChild(this.root);
    this.renderer = new Renderer(this.canvas);
  }

  static async open(parent: HTMLElement, opts: EditorOptions): Promise<Editor> {
    const ed = new Editor(parent, opts);
    try {
      await ed.init();
    } catch (e) {
      ed.destroy();
      throw e;
    }
    return ed;
  }

  // ------------------------------------------------------------------ kurulum
  private async init(): Promise<void> {
    const page = await loadPage(this.opts.pageId);
    this.page = page;
    const { width, height } = page.json;
    this.layout = makeLayout(width, height, page.json.palette.length);
    this.view = new Viewport(this.layout.sheetW, this.layout.sheetH);

    this.paint = document.createElement("canvas");
    this.paint.width = width;
    this.paint.height = height;
    this.paintCtx = this.paint.getContext("2d", { willReadFrequently: false })!;
    this.strokeCanvas = document.createElement("canvas");
    this.strokeCanvas.width = width;
    this.strokeCanvas.height = height;
    this.strokeCtx = this.strokeCanvas.getContext("2d")!;
    this.surface = new Surface(width, height);
    this.history = new History<LogEntry>(this.surface);
    this.progress = new Progress(page.json, this.surface);
    this.sound.enabled = this.opts.prefs.sound;

    this.buildUi();
    await this.restore();

    this.input = new InputController(this.canvas, {
      strokeStart: (p, kind) => this.strokeStart(p, kind),
      strokeMove: (pts) => this.strokeMove(pts),
      strokeEnd: () => this.strokeEnd(),
      strokeCancel: () => this.strokeCancel(),
      gestureStart: () => {
        this.viewAnim = null;
        this.gestureStart = this.view.snapshot();
      },
      gesture: (a0, b0, a1, b1) => {
        this.view.applyGesture(this.gestureStart, a0, b0, a1, b1);
        this.requestRender();
      },
      gestureEnd: (quick) => {
        if (quick) this.animateView(this.view.fitState());
      },
      pan: (dx, dy) => {
        this.viewAnim = null;
        this.view.pan(dx, dy);
        this.requestRender();
      },
      panEnd: () => {},
      wheelZoom: (p, f) => {
        this.viewAnim = null;
        this.view.zoomAt(p, f);
        this.view.constrain();
        this.requestRender();
      },
      twoFingerTap: () => this.undo(),
      threeFingerTap: () => this.redo(),
      // silgi seçiliyken basılı tutma bölgeyi temizler, değilse doldurur
      longPress: (p) => (this.tool === "eraser" ? this.clearAtScreen(p) : this.fillAtScreen(p)),
      penDetected: () => {
        this.opts.prefs.penUsed = true;
        void savePrefs(this.opts.prefs);
      },
    });
    this.input.penUsed = this.opts.prefs.penUsed;

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("pagehide", this.onVisibility);
    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(this.root);
    this.onResize(true);
    this.view.fit();
    if (this.finished) this.enterFinished(false);
    this.requestRender();
    // yalnızca geliştirme: tarayıcı testleri için erişim
    if (import.meta.env.DEV) (window as unknown as { __editor: Editor }).__editor = this;
  }

  private gestureStart: ViewState = { scale: 1, rot: 0, tx: 0, ty: 0 };

  private buildUi(): void {
    this.topbar = new Topbar(
      {
        gallery: () => void this.exit(),
        toggleSettings: () => this.toggleSettings(),
        toggleMiniPalette: () => this.toggleMini(),
        nextGap: () => this.nextGap(),
        undo: () => this.undo(),
        redo: () => this.redo(),
        dropColor: (cx, cy) => {
          const r = this.canvas.getBoundingClientRect();
          this.fillAtScreen({ x: cx - r.left, y: cy - r.top });
        },
      },
      this.canvas,
    );
    this.topbar.setTitle(this.page.json.title);
    this.sidebar = new Sidebar({
      size: (v, dragging) => {
        this.sizePct = v;
        this.showSizePreview(dragging);
        this.scheduleSave(false);
      },
      opacity: (v) => {
        this.opacity = v;
        this.scheduleSave(false);
      },
      picker: () => {
        this.picker = !this.picker;
        this.sidebar.setPicker(this.picker);
      },
      brush: () => this.setTool("brush"),
      // silgi düğmesi aç/kapa çalışır: ikinci dokunuş fırçaya döner
      eraser: () => this.setTool(this.tool === "eraser" ? "brush" : "eraser"),
    });
    this.mini = new MiniPalette(this.page.json.palette, (i) => this.select(i));
    this.topbar.paletteHost.appendChild(this.mini.el);
    this.root.append(this.topbar.el, this.sidebar.el, this.topbar.desk);
    this.setLeftHanded(this.opts.prefs.leftHanded);
    this.sidebar.setTool(this.tool);
    this.topbar.setMiniOpen(!this.opts.prefs.paletteHidden);
  }

  private async restore(): Promise<void> {
    let rec = null;
    try {
      rec = await loadSave(this.page.json.id, this.page.json.version);
    } catch (e) {
      const msg =
        e instanceof SaveError
          ? `${e.message} Bu sayfa boş olarak açılıyor; ilk boyamada eski kayıt silinecek.`
          : "Kayıt okunamadı. Bu sayfa boş olarak açılıyor.";
      void showDialog(this.root, msg, [{ label: "Tamam", value: "ok" }]);
      rec = null;
    }
    if (rec) {
      try {
        const bmp = await createImageBitmap(rec.paint);
        if (bmp.width !== this.paint.width || bmp.height !== this.paint.height) throw new SaveError("boyut");
        this.paintCtx.drawImage(bmp, 0, 0);
        bmp.close?.();
        const img = this.paintCtx.getImageData(0, 0, this.paint.width, this.paint.height);
        this.surface.data.set(img.data);
        // Sayfa yeniden üretildiyse günlükteki bölge kimlikleri geçersizdir: boyama kalır, günlük sıfırlanır.
        const sig = pageSignature(this.page.json);
        if (rec.pageSig !== sig) {
          this.log = [];
          this.dirtySinceSave = true;
          void showDialog(this.root, "Bu sayfa güncellendi. Boyaman korundu, hızlandırılmış tekrar geçmişi sıfırlandı.", [{ label: "Tamam", value: "ok" }]);
        } else this.log = rec.log;
        this.selected = clamp(rec.selectedColor | 0, 0, this.page.json.palette.length - 1);
        this.sizePct = clamp(rec.brush?.sizePct ?? DEFAULT_SIZE_PCT, 1, 100);
        this.opacity = clamp(rec.brush?.opacity ?? 100, 1, 100);
        this.tool = rec.brush?.tool === "eraser" ? "eraser" : "brush";
      } catch {
        this.paintCtx.clearRect(0, 0, this.paint.width, this.paint.height);
        this.surface.clear();
        this.log = [];
        void showDialog(this.root, "Kayıttaki boyama okunamadı. Sayfa boş olarak açılıyor.", [{ label: "Tamam", value: "ok" }]);
      }
    }
    this.progress.recomputeAll();
    this.finished = this.progress.isFinished();
    this.sidebar.sizeSlider.set(this.sizePct);
    this.sidebar.opacitySlider.set(this.opacity);
    this.sidebar.setTool(this.tool);
    this.afterSelection();
    this.updateStatus();
  }

  // ------------------------------------------------------------------ koordinat
  private toDrawing(p: Pt): Pt {
    const q = this.view.toPage(p);
    return { x: q.x - this.layout.drawX, y: q.y - this.layout.drawY };
  }

  private inDrawing(d: Pt, pad = 0): boolean {
    return d.x >= -pad && d.y >= -pad && d.x < this.layout.drawW + pad && d.y < this.layout.drawH + pad;
  }

  // ------------------------------------------------------------------ boyama
  private strokeStart(p: StrokePoint, _kind: string): boolean {
    this.finishFillAnim();
    const sheet = this.view.toPage(p);
    const box = boxAt(this.layout, sheet.x, sheet.y);
    if (box >= 0) {
      this.select(box);
      return false;
    }
    const d = this.toDrawing(p);
    if (this.picker) {
      if (this.inDrawing(d)) this.pickColor(d);
      this.picker = false;
      this.sidebar.setPicker(false);
      return false;
    }
    const px = sizePctToPx(this.sizePct);
    if (!this.inDrawing(d, px / 2)) return false;
    const eraser = this.tool === "eraser";
    let mask: { src: HTMLCanvasElement; x: number; y: number } | null = null;
    let region = -1;
    if (this.opts.prefs.assisted) {
      const { width, height } = this.page.json;
      region = regionAt(this.page.regionMap, width, height, d.x, d.y);
      if (region < 0) return false;
      mask = this.maskFor(region);
    }
    this.strokeStyle = {
      color: this.page.json.palette[this.selected].hex,
      sizePx: px,
      opacity: this.opacity / 100,
      eraser,
      clipRegion: region,
    };
    this.ras = new StrokeRasterizer(this.strokeCtx, this.strokeStyle, mask);
    this.ras.add(d.x, d.y, p.pressure);
    this.lastStrokePt = p;
    this.sound.strokeStart();
    this.requestRender();
    return true;
  }

  private strokeMove(pts: StrokePoint[]): void {
    if (!this.ras) return;
    for (const p of pts) {
      const d = this.toDrawing(p);
      this.ras.add(d.x, d.y, p.pressure);
    }
    const last = pts[pts.length - 1];
    if (this.lastStrokePt) this.sound.strokeSpeed(Math.hypot(last.x - this.lastStrokePt.x, last.y - this.lastStrokePt.y));
    this.lastStrokePt = last;
    this.requestRender();
  }

  private strokeCancel(): void {
    this.sound.strokeEnd();
    if (!this.ras) return;
    const dirty = this.ras.dirty && clipRect(this.ras.dirty, this.paint.width, this.paint.height);
    if (dirty) this.strokeCtx.clearRect(dirty.x, dirty.y, dirty.w, dirty.h);
    this.ras = null;
    this.strokeStyle = null;
    this.requestRender();
  }

  private strokeEnd(): void {
    this.sound.strokeEnd();
    const ras = this.ras;
    const style = this.strokeStyle;
    this.ras = null;
    this.strokeStyle = null;
    if (!ras || !style) return;
    ras.finish();
    const dirty = ras.dirty && clipRect(ras.dirty, this.paint.width, this.paint.height);
    if (!dirty) return;
    const tiles = this.history.capture(dirty);
    compositeStroke(this.paintCtx, this.strokeCanvas, dirty, style);
    this.strokeCtx.clearRect(dirty.x, dirty.y, dirty.w, dirty.h);
    this.syncSurface(dirty);
    const pts: number[] = [];
    for (const [x, y, pr] of ras.points) pts.push(round1(x), round1(y), Math.round(pr * 100) / 100);
    const entry: LogEntry = {
      t: "stroke",
      color: style.color,
      size: round1(style.sizePx),
      opacity: style.opacity,
      eraser: style.eraser,
      mode: this.opts.prefs.assisted ? "assisted" : "free",
      region: style.clipRegion,
      pts,
    };
    this.commitOp(tiles, entry, [dirty]);
  }

  private commitOp(tiles: ReturnType<History["capture"]>, entry: LogEntry, rects: Rect[]): void {
    this.history.commit(tiles, entry);
    this.log.push(entry);
    this.redoLog = [];
    this.afterChange(rects);
  }

  /** Boya tuvalinden CPU kopyasına geri okuma. */
  private syncSurface(r: Rect): void {
    const img = this.paintCtx.getImageData(r.x, r.y, r.w, r.h);
    this.surface.write(r, img.data);
  }

  /** CPU kopyasından boya tuvaline yazma. */
  private pushSurface(r: Rect): void {
    const data = this.surface.read(r);
    this.paintCtx.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, r.w, r.h), r.x, r.y);
  }

  private maskFor(region: number): { src: HTMLCanvasElement; x: number; y: number } {
    const r = this.page.json.regions[region];
    const rect = regionRect(r);
    let cv = this.masks.get(region);
    if (!cv) {
      const { data } = regionMask(this.page.regionMap, this.page.json.width, r);
      cv = document.createElement("canvas");
      cv.width = rect.w;
      cv.height = rect.h;
      cv.getContext("2d")!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, rect.w, rect.h), 0, 0);
      if (this.masks.size > 64) this.masks.clear();
      this.masks.set(region, cv);
    }
    return { src: cv, x: rect.x, y: rect.y };
  }

  // ------------------------------------------------------------------ doldurma
  private fillAtScreen(p: Pt): void {
    if (this.input?.isDrawing) return;
    this.finishFillAnim();
    const d = this.toDrawing(p);
    const { width, height, regions } = this.page.json;
    const id = regionAt(this.page.regionMap, width, height, d.x, d.y);
    if (id < 0) return;
    const region = regions[id];
    if (this.opts.prefs.assisted && region.color !== this.selected) {
      // yardımlı modda yanlış renk reddedilir; doğru palet kutusu parlar
      this.flash = { color: region.color, t: 0, start: performance.now() };
      this.flashMini(region.color);
      this.requestRender();
      return;
    }
    const hex = this.page.json.palette[this.selected].hex;
    const [r, g, b] = this.page.rgb[this.selected];
    const rect = regionRect(region);
    const tiles = this.history.capture(rect);
    fillRegion(this.surface, this.page.regionMap, region, [r, g, b, 255]);
    const entry: LogEntry = { t: "fill", region: id, color: hex, x: Math.round(d.x), y: Math.round(d.y) };
    if (reducedMotion()) {
      this.pushSurface(rect);
    } else {
      const { data } = regionMask(this.page.regionMap, width, region);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]) {
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
        }
      }
      const cv = document.createElement("canvas");
      cv.width = rect.w;
      cv.height = rect.h;
      cv.getContext("2d")!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, rect.w, rect.h), 0, 0);
      this.fillAnim = { canvas: cv, x: rect.x, y: rect.y, cx: d.x, cy: d.y, t: 0, start: performance.now(), rect };
    }
    this.commitOp(tiles, entry, [rect]);
    this.requestRender();
  }

  /** Silgi: bölgenin tamamını tek seferde temizler. */
  private clearAtScreen(p: Pt): void {
    if (this.input?.isDrawing) return;
    this.finishFillAnim();
    const d = this.toDrawing(p);
    const { width, height, regions } = this.page.json;
    const id = regionAt(this.page.regionMap, width, height, d.x, d.y);
    if (id < 0) return;
    const region = regions[id];
    const rect = regionRect(region);
    // boş bölgede geçmişe boş adım ekleme
    const map = this.page.regionMap;
    const data = this.surface.data;
    let painted = false;
    for (let y = rect.y; y < rect.y + rect.h && !painted; y++) {
      for (let i = y * width + rect.x, end = i + rect.w; i < end; i++) {
        if (map[i] === id && data[i * 4 + 3] !== 0) {
          painted = true;
          break;
        }
      }
    }
    if (!painted) {
      toast(this.root, "Bu bölge zaten boş.");
      return;
    }
    const tiles = this.history.capture(rect);
    fillRegion(this.surface, map, region, [0, 0, 0, 0]);
    this.pushSurface(rect);
    this.commitOp(tiles, { t: "clear", region: id, x: Math.round(d.x), y: Math.round(d.y) }, [rect]);
    this.requestRender();
  }

  private finishFillAnim(): void {
    if (!this.fillAnim) return;
    this.pushSurface(this.fillAnim.rect);
    this.fillAnim = null;
    this.requestRender();
  }

  private pickColor(d: Pt): void {
    const [r, g, b, a] = this.surface.pixel(Math.floor(d.x), Math.floor(d.y));
    const k = a / 255;
    const cr = r * k + 255 * (1 - k);
    const cg = g * k + 255 * (1 - k);
    const cb = b * k + 255 * (1 - k);
    let best = 0;
    let bestD = Infinity;
    this.page.rgb.forEach(([pr, pg, pb], i) => {
      const dd = (pr - cr) ** 2 + (pg - cg) ** 2 + (pb - cb) ** 2;
      if (dd < bestD) {
        bestD = dd;
        best = i;
      }
    });
    this.select(best);
  }

  // ------------------------------------------------------------------ geçmiş
  undo(): void {
    if (this.ras) return;
    this.finishFillAnim();
    const res = this.history.undo();
    if (!res) return;
    res.rects.forEach((r) => this.pushSurface(r));
    const e = this.log.pop();
    if (e) this.redoLog.push(e);
    this.afterChange(res.rects);
  }

  redo(): void {
    if (this.ras) return;
    this.finishFillAnim();
    const res = this.history.redo();
    if (!res) return;
    res.rects.forEach((r) => this.pushSurface(r));
    const e = this.redoLog.pop();
    if (e) this.log.push(e);
    this.afterChange(res.rects);
  }

  // ------------------------------------------------------------------ ilerleme
  private afterChange(rects: Rect[]): void {
    const { completed, reverted } = this.progress.updateRects(rects);
    if (completed.length) this.sound.regionComplete();
    const sel = this.selected;
    const touched = [...completed, ...reverted].some((id) => this.page.json.regions[id].color === sel);
    if (touched && this.opts.prefs.highlight) this.rebuildHighlight();
    this.updateStatus();
    const fin = this.progress.isFinished();
    if (fin && !this.finished) {
      this.finished = true;
      this.enterFinished(true);
    } else if (!fin && this.finished) {
      this.finished = false;
      this.leaveFinished();
    }
    this.scheduleSave(true);
    this.requestRender();
  }

  private updateStatus(): void {
    this.topbar.setPercent(this.progress.percent());
    this.topbar.setUndoRedo(this.history.canUndo, this.history.canRedo);
    this.mini?.update(this.selected, (i) => this.progress.colorDone(i));
    this.updateTube();
  }

  private select(i: number): void {
    this.selected = i;
    if (this.tool === "eraser") this.setTool("brush");
    this.afterSelection();
    this.scheduleSave(false);
  }

  private afterSelection(): void {
    this.updateTube();
    this.sidebar.setColor(this.page.json.palette[this.selected].hex);
    this.mini?.update(this.selected, (i) => this.progress.colorDone(i));
    this.mini?.reveal(this.selected);
    if (this.opts.prefs.highlight) this.rebuildHighlight();
    this.requestRender();
  }

  private rebuildHighlight(): void {
    this.highlight = buildHighlight(this.page, this.selected, this.progress.complete, this.highlight);
  }

  private eraserHintShown = false;

  private setTool(t: "brush" | "eraser"): void {
    const changed = this.tool !== t;
    this.tool = t;
    this.sidebar?.setTool(t);
    if (changed && t === "eraser" && !this.eraserHintShown) {
      this.eraserHintShown = true;
      toast(this.root, "Silgi: çizerek sil ya da bir bölgeye basılı tutarak tamamını temizle.", 3500);
    }
  }

  private nextGap(): void {
    const center = this.toDrawing({ x: this.view.screenW / 2, y: this.view.screenH / 2 });
    const id = this.progress.nextGap(this.selected, center);
    if (id < 0) {
      toast(this.root, "Bu renkte boş bölge kalmadı.");
      return;
    }
    const r = this.page.json.regions[id];
    const bw = r.bbox[2] - r.bbox[0] + 1;
    const bh = r.bbox[3] - r.bbox[1] + 1;
    const sw = this.view.screenW;
    const sh = this.view.screenH - this.view.insetTop;
    const scale = clamp(Math.min((sw * 0.45) / bw, (sh * 0.45) / bh), this.view.fitScale(), Math.min(this.view.maxScale(), 4));
    const target = new Viewport(this.view.contentW, this.view.contentH);
    Object.assign(target, this.view.snapshot(), {
      screenW: this.view.screenW,
      screenH: this.view.screenH,
      insetTop: this.view.insetTop,
    });
    target.centerOn({ x: r.label.x + this.layout.drawX, y: r.label.y + this.layout.drawY }, scale);
    this.animateView(target.snapshot());
  }

  private animateView(to: ViewState, dur = 450): void {
    if (reducedMotion()) {
      Object.assign(this.view, to);
      this.requestRender();
      return;
    }
    this.viewAnim = { from: this.view.snapshot(), to, start: performance.now(), dur };
    this.requestRender();
  }

  // ------------------------------------------------------------------ bitiş
  private enterFinished(animate: boolean): void {
    if (animate && !reducedMotion()) this.finishAnim = { start: performance.now() };
    else this.linesAlpha = 0;
    this.finishEl?.remove();
    const el = document.createElement("div");
    el.className = "finish";
    el.innerHTML = `<p class="finish-title">Eserin hazır.</p>
      <div class="finish-row"><button data-a="replay">Tekrar izle</button><button data-a="save">Görseli kaydet</button><button class="secondary" data-a="gallery">Salona dön</button></div>`;
    el.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest("button")?.dataset.a;
      if (a === "replay") void this.showReplay();
      if (a === "save") void this.exportPng();
      if (a === "gallery") void this.exit();
    });
    this.root.appendChild(el);
    this.root.classList.add("finished");
    this.finishEl = el;
    // araçlar gizlenir, sayfa çerçeveyle birlikte ortalanır
    this.view.pad = 64;
    this.measureInsets();
    this.animateView(this.view.fitState(), animate ? 600 : 0);
    this.requestRender();
  }

  private leaveFinished(): void {
    this.finishAnim = null;
    this.linesAlpha = 1;
    this.root.classList.remove("finished");
    this.finishEl?.remove();
    this.finishEl = null;
    this.view.pad = 24;
    this.measureInsets();
  }

  async exportPng(): Promise<void> {
    const cv = document.createElement("canvas");
    cv.width = this.paint.width;
    cv.height = this.paint.height;
    const ctx = cv.getContext("2d")!;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(this.paint, 0, 0);
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/png"));
    if (blob) await saveToDevice(this.root, blob, `${this.page.json.id}.png`);
  }

  private async showReplay(): Promise<void> {
    const ov = document.createElement("div");
    ov.className = "overlay";
    const box = document.createElement("div");
    box.className = "replay-box";
    const cv = document.createElement("canvas");
    const k = Math.min(1, 1000 / this.page.json.height);
    cv.width = Math.round(this.page.json.width * k);
    cv.height = Math.round(this.page.json.height * k);
    cv.style.aspectRatio = `${cv.width} / ${cv.height}`;
    const row = document.createElement("div");
    row.className = "finish";
    row.style.position = "static";
    row.style.animation = "none";
    const close = document.createElement("button");
    close.textContent = "Kapat";
    close.className = "secondary";
    row.appendChild(close);
    const mime = pickRecorderMime();
    let exportBtn: HTMLButtonElement | null = null;
    if (mime) {
      exportBtn = document.createElement("button");
      exportBtn.textContent = "Videoyu kaydet";
      row.appendChild(exportBtn);
    }
    box.append(cv, row);
    ov.appendChild(box);
    this.root.appendChild(ov);
    let handle = playReplay(this.page, this.log, cv, false);
    close.onclick = () => {
      handle.stop();
      ov.remove();
    };
    if (exportBtn) {
      exportBtn.onclick = async () => {
        handle.stop();
        exportBtn!.disabled = true;
        exportBtn!.textContent = "Kaydediliyor…";
        handle = playReplay(this.page, this.log, cv, true);
        const blob = await handle.done;
        exportBtn!.disabled = false;
        exportBtn!.textContent = "Videoyu kaydet";
        if (blob && blob.size > 0) await saveToDevice(this.root, blob, `${this.page.json.id}-tekrar.${mime!.includes("mp4") ? "mp4" : "webm"}`);
      };
    }
  }

  // ------------------------------------------------------------------ arayüz
  private showSizePreview(dragging: boolean): void {
    if (!dragging) {
      this.sizePreview?.remove();
      this.sizePreview = null;
      return;
    }
    if (!this.sizePreview) {
      this.sizePreview = document.createElement("div");
      this.sizePreview.className = "size-preview";
      this.sizePreview.innerHTML = `<span class="lbl"></span><div class="dot-wrap"><div class="dot"></div></div>`;
      this.root.appendChild(this.sizePreview);
    }
    const a = this.sidebar.sizeAnchor();
    const rootR = this.root.getBoundingClientRect();
    const px = sizePctToPx(this.sizePct) * this.view.scale; // gerçek ölçekte iz
    const shown = Math.max(1, Math.min(px, 260));
    this.sizePreview.querySelector(".lbl")!.textContent = `Boyut %${this.sizePct}`;
    const dot = this.sizePreview.querySelector<HTMLElement>(".dot")!;
    dot.style.width = dot.style.height = `${shown}px`;
    dot.style.background = this.tool === "eraser" ? "#ddd" : this.page.json.palette[this.selected].hex;
    dot.style.boxShadow = "0 0 0 1px rgba(255,255,255,0.5)";
    const pw = this.sizePreview.offsetWidth;
    const ph = this.sizePreview.offsetHeight;
    let left = this.opts.prefs.leftHanded ? a.left - rootR.left - pw - 14 : a.right - rootR.left + 18;
    let top = a.top - rootR.top + a.height / 2 - ph / 2;
    if (left < 0 || left + pw > rootR.width) {
      // telefonda kaydırıcı alttaki tepside: önizleme üstünde
      left = Math.min(Math.max(8, a.left - rootR.left), rootR.width - pw - 8);
      top = a.top - rootR.top - ph - 12;
    }
    this.sizePreview.style.left = `${left}px`;
    this.sizePreview.style.top = `${top}px`;
  }

  private toggleSettings(): void {
    if (this.settingsEl) {
      this.settingsEl.remove();
      this.settingsEl = null;
      return;
    }
    const p = this.opts.prefs;
    const el = document.createElement("div");
    el.className = "panel";
    const opt = (key: keyof Prefs, label: string) =>
      `<label><input type="checkbox" data-k="${key}" ${p[key] ? "checked" : ""}/> ${label}</label>`;
    el.innerHTML = [
      opt("hideLines", "Çizgileri gizle"),
      opt("highlight", "Seçili rengin boşluklarını vurgula"),
      opt("assisted", "Yardımlı mod (taşma olmaz)"),
      `<div class="sep"></div>`,
      opt("leftHanded", "Solak (paneli sağa al)"),
      opt("sound", "Ses"),
    ].join("");
    el.addEventListener("change", (e) => {
      const inp = e.target as HTMLInputElement;
      const k = inp.dataset.k as keyof Prefs;
      (p as unknown as Record<string, boolean>)[k] = inp.checked;
      if (k === "leftHanded") this.setLeftHanded(inp.checked);
      if (k === "sound") this.sound.enabled = inp.checked;
      if (k === "highlight") {
        if (inp.checked) this.rebuildHighlight();
        else this.highlight = null;
      }
      void savePrefs(p);
      this.requestRender();
    });
    this.root.appendChild(el);
    this.settingsEl = el;
    const closer = (e: PointerEvent) => {
      if (!this.settingsEl) {
        window.removeEventListener("pointerdown", closer, true);
        return;
      }
      const t = e.target as HTMLElement;
      if (!this.settingsEl.contains(t) && !t.closest('[data-a="settings"]')) {
        this.settingsEl.remove();
        this.settingsEl = null;
        window.removeEventListener("pointerdown", closer, true);
      }
    };
    window.addEventListener("pointerdown", closer, true);
  }

  private toggleMini(): void {
    const prefs = this.opts.prefs;
    prefs.paletteHidden = !prefs.paletteHidden;
    this.topbar.setMiniOpen(!prefs.paletteHidden);
    void savePrefs(prefs);
    this.onResize();
  }

  private setLeftHanded(left: boolean): void {
    this.sidebar.setLeftHanded(left);
    this.topbar.desk.classList.toggle("left", left);
    if (this.view) this.onResize();
  }

  private updateTube(): void {
    const p = this.page.json.palette[this.selected];
    this.topbar.setColor(p.hex, p.symbol, this.progress.remainingByColor[this.selected]);
  }

  /** Araç kavanozu, masa sütunu ve üst şeridin kapladığı kenarları ölç; sayfa kalan alana sığar. */
  private measureInsets(): void {
    const root = this.root.getBoundingClientRect();
    const w = root.width;
    const h = root.height;
    const v = this.view;
    v.insetTop = this.topbar.el.getBoundingClientRect().bottom - root.top;
    v.insetLeft = v.insetRight = v.insetBottom = 0;
    for (const el of [this.sidebar.el, this.topbar.desk, this.finishEl]) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const x0 = r.left - root.left;
      const x1 = r.right - root.left;
      const y0 = r.top - root.top;
      if (r.width > w * 0.6) v.insetBottom = Math.max(v.insetBottom, h - y0);
      else if (x0 + r.width / 2 < w / 2) v.insetLeft = Math.max(v.insetLeft, x1);
      else v.insetRight = Math.max(v.insetRight, w - x0);
    }
  }

  private flashMini(color: number): void {
    const b = this.mini?.button(color);
    this.mini?.reveal(color);
    b?.animate([{ transform: "scale(1)" }, { transform: "scale(1.25)" }, { transform: "scale(1)" }], { duration: 300, iterations: 2 });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if (e.code === "Space") {
      this.input.spaceHeld = true;
      e.preventDefault();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      this.redo();
    } else if (e.key === "[" || e.key === "]") {
      this.sizePct = clamp(this.sizePct + (e.key === "]" ? 1 : -1) * (e.shiftKey ? 10 : 2), 1, 100);
      this.sidebar.sizeSlider.set(this.sizePct);
      this.showSizePreview(true);
      clearTimeout(this.keyPreviewTimer);
      this.keyPreviewTimer = window.setTimeout(() => this.showSizePreview(false), 700);
    }
  };
  private keyPreviewTimer = 0;

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "Space") this.input.spaceHeld = false;
  };

  private onResize(first = false): void {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    this.renderer.resize(w, h);
    const wasFit = !first && this.view.rot === 0 && Math.abs(this.view.scale - this.view.fitScale()) < 1e-6;
    this.measureInsets();
    if (first) {
      this.view.screenW = w;
      this.view.screenH = h;
    } else {
      this.view.resize(w, h);
      // kenar panelleri değişince (palet gizle, solak) sığdırılmış görünüm yeniden sığar
      if (wasFit) this.view.fit();
    }
    this.requestRender();
  }

  // ------------------------------------------------------------------ çizim döngüsü
  requestRender(): void {
    if (this.raf || this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    this.raf = 0;
    let again = false;
    if (this.viewAnim) {
      const t = Math.min(1, (now - this.viewAnim.start) / Math.max(1, this.viewAnim.dur));
      const e = 1 - (1 - t) ** 3;
      Object.assign(this.view, lerpState(this.viewAnim.from, this.viewAnim.to, e));
      if (t >= 1) this.viewAnim = null;
      else again = true;
    }
    if (this.fillAnim) {
      this.fillAnim.t = Math.min(1, (now - this.fillAnim.start) / FILL_ANIM_MS);
      if (this.fillAnim.t >= 1) this.finishFillAnim();
      else again = true;
    }
    if (this.flash) {
      this.flash.t = (now - this.flash.start) / 700;
      if (this.flash.t >= 1) this.flash = null;
      else again = true;
    }
    if (this.finishAnim) {
      const t = (now - this.finishAnim.start - 500) / 1500;
      this.linesAlpha = clamp(1 - t, 0, 1);
      if (t >= 1) this.finishAnim = null;
      else again = true;
    }
    this.renderer.render({
      page: this.page,
      layout: this.layout,
      view: this.view,
      paint: this.paint,
      stroke: this.ras && this.strokeStyle ? { canvas: this.strokeCanvas, style: this.strokeStyle } : null,
      fillAnim: this.fillAnim,
      highlight: this.opts.prefs.highlight ? this.highlight : null,
      highlightScale: 2,
      showLines: !this.opts.prefs.hideLines,
      linesAlpha: this.linesAlpha,
      complete: this.progress.complete,
      colorDone: (c) => this.progress.colorDone(c),
      selected: this.selected,
      frame: this.finished ? 1 - this.linesAlpha : 0,
      flash: this.flash,
    });
    if (again) this.requestRender();
  };

  // ------------------------------------------------------------------ kayıt
  private scheduleSave(contentChanged: boolean): void {
    if (contentChanged) this.dirtySinceSave = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveNow(), SAVE_DELAY_MS);
  }

  private saveSettingsOnly = false;

  saveNow(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.saving = this.saving.then(() => this.doSave()).catch((e) => {
      console.error("kayıt hatası", e);
      toast(this.root, "Kayıt yapılamadı. Depolama alanı dolu olabilir.");
    });
    return this.saving;
  }

  private async doSave(): Promise<void> {
    if (this.destroyed && !this.dirtySinceSave) return;
    // hiç boyanmamış ve günlüğü boş sayfa için kayıt oluşturma
    if (this.log.length === 0 && !this.history.canUndo && !this.dirtySinceSave && !this.saveSettingsOnly) {
      const any = this.surface.data.some((v, i) => (i & 3) === 3 && v > 0);
      if (!any) return;
    }
    this.dirtySinceSave = false;
    const paint = await new Promise<Blob | null>((res) => this.paint.toBlob(res, "image/png"));
    if (!paint) throw new Error("PNG üretilemedi");
    const thumb = await this.makeThumb();
    await putSave({
      id: this.page.json.id,
      format: SAVE_FORMAT,
      pageVersion: this.page.json.version,
      pageSig: pageSignature(this.page.json),
      paint,
      thumb,
      completed: [...this.progress.complete.keys()].filter((i) => this.progress.complete[i]),
      percent: this.progress.percent(),
      log: this.log,
      selectedColor: this.selected,
      brush: { sizePct: this.sizePct, opacity: this.opacity, tool: this.tool },
      updatedAt: Date.now(),
    });
  }

  private async makeThumb(): Promise<Blob | null> {
    const w = 360;
    const h = Math.round((w * this.paint.height) / this.paint.width);
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.paint, 0, 0, w, h);
    if (!this.finished) {
      ctx.globalAlpha = 0.6;
      ctx.drawImage(this.page.lines, 0, 0, w, h);
    }
    return new Promise((res) => cv.toBlob(res, "image/png"));
  }

  private onVisibility = (): void => {
    if (document.visibilityState === "hidden" || document.hidden) void this.saveNow();
  };

  async exit(): Promise<void> {
    this.finishFillAnim();
    await this.saveNow();
    this.destroy();
    this.opts.onExit();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.saveTimer);
    this.input?.destroy();
    this.ro?.disconnect();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("pagehide", this.onVisibility);
    this.sound.strokeEnd();
    this.root.remove();
    // büyük tuvalleri serbest bırak (iOS bellek sınırı)
    for (const c of [this.paint, this.strokeCanvas]) if (c) c.width = c.height = 0;
  }
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export async function confirmRestart(parent: HTMLElement): Promise<boolean> {
  return confirmDialog(parent, "Bu sayfadaki boyama silinecek ve baştan başlanacak. Emin misin?", "Baştan başla");
}
