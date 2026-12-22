/// <reference lib="webworker" />
/**
 * Sayfa üretim çekirdeğini (build.ts) Web Worker içinde çalıştırır; arayüz donmaz.
 * İptal: ana iş parçacığı worker'ı terminate() eder, yarım sonuç hiçbir yere yazılmaz.
 * Ağ isteği yapmaz: fotoğraf cihazdan çıkmaz.
 */
import type { PageJson } from "../engine/page";
import { buildPage, type BuildOptions } from "./build";
import { regionBytes, renderColored } from "./pack";

export type WorkerRequest = {
  kind: "preview" | "full";
  rgb: ArrayBuffer;
  width: number;
  height: number;
  opts: Omit<BuildOptions, "log" | "progress">;
};

export type WorkerResponse =
  | { type: "progress"; fraction: number; stage: string }
  | {
      type: "preview";
      page: PageJson;
      colored: ArrayBuffer; // RGBA, çizgili renkli hâl
      lines: ArrayBuffer; // RGBA, saydam zeminli kontur
    }
  | { type: "full"; page: PageJson; regions: Blob; lines: Blob; thumb: Blob }
  | { type: "error"; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

async function gzip(data: Uint8Array): Promise<Blob> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

function rgbaToCanvas(rgba: Uint8ClampedArray, w: number, h: number): OffscreenCanvas {
  const cv = new OffscreenCanvas(w, h);
  cv.getContext("2d")!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return cv;
}

ctx.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    const res = buildPage(
      { width: req.width, height: req.height, data: new Uint8Array(req.rgb) },
      { ...req.opts, progress: (fraction, stage) => ctx.postMessage({ type: "progress", fraction: req.kind === "full" ? fraction * 0.9 : fraction, stage } satisfies WorkerResponse) },
    );
    const { page, labels, lines } = res;
    const colored = renderColored(page, labels, lines);
    if (req.kind === "preview") {
      const msg: WorkerResponse = { type: "preview", page, colored: colored.buffer as ArrayBuffer, lines: lines.buffer as ArrayBuffer };
      ctx.postMessage(msg, [msg.colored, msg.lines]);
      return;
    }
    ctx.postMessage({ type: "progress", fraction: 0.92, stage: "Kaydediliyor" } satisfies WorkerResponse);
    const regions = await gzip(regionBytes(labels));
    const linesBlob = await rgbaToCanvas(lines, page.width, page.height).convertToBlob({ type: "image/png" });
    const full = rgbaToCanvas(colored, page.width, page.height);
    const s = Math.min(360 / page.width, 510 / page.height);
    const tw = Math.max(1, Math.round(page.width * s)), th = Math.max(1, Math.round(page.height * s));
    const tc = new OffscreenCanvas(tw, th);
    const tctx = tc.getContext("2d")!;
    tctx.imageSmoothingQuality = "high";
    tctx.drawImage(full, 0, 0, tw, th);
    const thumb = await tc.convertToBlob({ type: "image/png" });
    ctx.postMessage({ type: "full", page, regions, lines: linesBlob, thumb } satisfies WorkerResponse);
  } catch (e) {
    ctx.postMessage({ type: "error", message: e instanceof Error ? e.message : String(e) } satisfies WorkerResponse);
  }
};
