/**
 * Hızlandırılmış tekrar: işlem günlüğünü boş katmana sırayla uygular,
 * toplam süreyi 5-10 saniyeye ölçekler. Dışa aktarma: captureStream + MediaRecorder.
 */
import { compositeStroke, StrokeRasterizer } from "../engine/brush";
import { regionMask, regionRect } from "../engine/fill";
import type { LoadedPage } from "../engine/page";
import { hexToRgb } from "../engine/page";
import type { LogEntry } from "../storage/db";

export function replayDurationMs(n: number): number {
  return Math.min(10000, Math.max(5000, n * 120));
}

export function pickRecorderMime(): string | null {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") return null;
  const candidates = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c)) return c;
    } catch {
      /* yoksay */
    }
  }
  return null;
}

/** Tek bir günlük girdisini katmana uygular. */
export class OpApplier {
  private tmp: HTMLCanvasElement;
  private masks = new Map<number, HTMLCanvasElement>();

  constructor(
    private page: LoadedPage,
    private layer: HTMLCanvasElement,
  ) {
    this.tmp = document.createElement("canvas");
    this.tmp.width = layer.width;
    this.tmp.height = layer.height;
  }

  private mask(region: number): { src: HTMLCanvasElement; x: number; y: number } {
    const r = this.page.json.regions[region];
    let cv = this.masks.get(region);
    const { rect, data } = regionMask(this.page.regionMap, this.page.json.width, r);
    if (!cv) {
      cv = document.createElement("canvas");
      cv.width = rect.w;
      cv.height = rect.h;
      cv.getContext("2d")!.putImageData(new ImageData(data as unknown as Uint8ClampedArray<ArrayBuffer>, rect.w, rect.h), 0, 0);
      this.masks.set(region, cv);
    }
    return { src: cv, x: rect.x, y: rect.y };
  }

  apply(op: LogEntry): void {
    const ctx = this.layer.getContext("2d")!;
    if (op.t === "fill" || op.t === "clear") {
      const r = this.page.json.regions[op.region];
      if (!r) return;
      const rect = regionRect(r);
      const img = ctx.getImageData(rect.x, rect.y, rect.w, rect.h);
      const clear = op.t === "clear";
      const [cr, cg, cb] = clear ? [0, 0, 0] : hexToRgb(op.color);
      const map = this.page.regionMap;
      const W = this.page.json.width;
      for (let y = 0; y < rect.h; y++) {
        for (let x = 0; x < rect.w; x++) {
          if (map[(rect.y + y) * W + rect.x + x] === op.region) {
            const p = (y * rect.w + x) * 4;
            img.data[p] = cr;
            img.data[p + 1] = cg;
            img.data[p + 2] = cb;
            img.data[p + 3] = clear ? 0 : 255;
          }
        }
      }
      ctx.putImageData(img, rect.x, rect.y);
      return;
    }
    const tctx = this.tmp.getContext("2d")!;
    tctx.clearRect(0, 0, this.tmp.width, this.tmp.height);
    const style = { color: op.color, sizePx: op.size, opacity: op.opacity, eraser: op.eraser, clipRegion: op.region };
    const ras = new StrokeRasterizer(tctx, style, op.mode === "assisted" && op.region >= 0 ? this.mask(op.region) : null);
    for (let i = 0; i + 2 < op.pts.length; i += 3) ras.add(op.pts[i], op.pts[i + 1], op.pts[i + 2]);
    ras.finish();
    if (ras.dirty) compositeStroke(ctx, this.tmp, ras.dirty, style);
  }
}

export interface ReplayHandle {
  done: Promise<Blob | null>;
  stop(): void;
}

/**
 * Tekrarı görüntü tuvalinde oynatır. record=true ise video Blob'u döner.
 */
export function playReplay(page: LoadedPage, log: LogEntry[], display: HTMLCanvasElement, record: boolean): ReplayHandle {
  const { width, height } = page.json;
  const layer = document.createElement("canvas");
  layer.width = width;
  layer.height = height;
  const applier = new OpApplier(page, layer);
  const dctx = display.getContext("2d")!;
  const total = replayDurationMs(log.length);
  let stopped = false;
  let raf = 0;
  let finishFn: (() => void) | null = null;

  const draw = () => {
    dctx.fillStyle = "#FFFFFF";
    dctx.fillRect(0, 0, display.width, display.height);
    dctx.imageSmoothingQuality = "high";
    dctx.drawImage(layer, 0, 0, display.width, display.height);
  };

  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];
  const mime = record ? pickRecorderMime() : null;
  if (record && mime) {
    const stream = display.captureStream(30);
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  }

  const done = new Promise<Blob | null>((resolve) => {
    let applied = 0;
    let t0 = -1;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mime! }));
        // son kareyi biraz tut
        setTimeout(() => recorder!.stop(), 800);
      } else resolve(null);
    };
    const tick = (now: number) => {
      if (stopped) {
        finish();
        return;
      }
      if (t0 < 0) t0 = now;
      const t = Math.min(1, (now - t0) / total);
      const target = Math.round(t * log.length);
      let changed = false;
      while (applied < target) {
        applier.apply(log[applied++]);
        changed = true;
      }
      if (changed || t === 0) draw();
      if (t >= 1) {
        draw();
        finish();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    finishFn = finish;
    draw();
    recorder?.start(250);
    raf = requestAnimationFrame(tick);
  });

  return {
    done,
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      finishFn?.();
    },
  };
}
