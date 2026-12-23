/**
 * Görseli/videoyu cihaza kaydeder. Dokunmatik cihazlarda paylaşım sayfası
 * açılır: iPad'de "Görüntüyü Kaydet", Android'de Galeri/Fotoğraflar seçilerek
 * dosya fotoğraf galerisine girer. Paylaşım yoksa (masaüstü) dosya indirilir.
 */
import { downloadBlob, showDialog } from "./dialog";

export interface SaveEnv {
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
  coarse: boolean;
  download: (blob: Blob, name: string) => void;
  /** Kullanıcı hareketi gerekiyorsa tekrar dokunmasını ister; vazgeçerse false. */
  askTap: () => Promise<boolean>;
}

export type SaveResult = "shared" | "cancelled" | "downloaded";

function browserEnv(parent: HTMLElement): SaveEnv {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  return {
    canShare: nav.canShare?.bind(nav),
    share: nav.share?.bind(nav),
    coarse: matchMedia("(pointer: coarse)").matches,
    download: downloadBlob,
    askTap: () =>
      showDialog(parent, "Görsel hazır.", [
        { label: "Vazgeç", value: "no", secondary: true },
        { label: "Galeriye kaydet", value: "yes" },
      ]).then((v) => v === "yes"),
  };
}

export async function saveFile(blob: Blob, name: string, env: SaveEnv): Promise<SaveResult> {
  const file = new File([blob], name, { type: blob.type });
  const data: ShareData = { files: [file] };
  let shareable = false;
  try {
    shareable = env.coarse && !!env.share && !!env.canShare?.(data);
  } catch {
    shareable = false;
  }
  if (!shareable) {
    env.download(blob, name);
    return "downloaded";
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await env.share!(data);
      return "shared";
    } catch (e) {
      const n = (e as DOMException)?.name;
      if (n === "AbortError") return "cancelled";
      // Görsel hazırlanırken dokunma "taze" sayılmaz olabilir: bir kez daha dokunmasını iste.
      if (n === "NotAllowedError" && attempt === 0) {
        if (!(await env.askTap())) return "cancelled";
        continue;
      }
      break;
    }
  }
  env.download(blob, name);
  return "downloaded";
}

export function saveToDevice(parent: HTMLElement, blob: Blob, name: string): Promise<SaveResult> {
  return saveFile(blob, name, browserEnv(parent));
}
