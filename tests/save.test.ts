import { describe, expect, it } from "vitest";
import { saveFile, type SaveEnv } from "../src/ui/save";

function env(over: Partial<SaveEnv> & { shareErrors?: string[] } = {}) {
  const log: string[] = [];
  const errs = [...(over.shareErrors ?? [])];
  const e: SaveEnv = {
    coarse: true,
    canShare: (d) => !!d.files?.length,
    share: async (d) => {
      log.push(`share:${d.files![0].name}`);
      const n = errs.shift();
      if (n) throw new DOMException("x", n);
    },
    download: (_b, name) => log.push(`download:${name}`),
    askTap: async () => {
      log.push("ask");
      return true;
    },
    ...over,
  };
  return { e, log };
}
const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });

describe("cihaza kaydet", () => {
  it("dokunmatikte paylaşım sayfası açılır (galeriye kaydet)", async () => {
    const { e, log } = env();
    expect(await saveFile(blob, "a.png", e)).toBe("shared");
    expect(log).toEqual(["share:a.png"]);
  });
  it("masaüstünde (fare) indirilir", async () => {
    const { e, log } = env({ coarse: false });
    expect(await saveFile(blob, "a.png", e)).toBe("downloaded");
    expect(log).toEqual(["download:a.png"]);
  });
  it("dosya paylaşımı yoksa indirilir", async () => {
    const { e, log } = env({ canShare: () => false });
    expect(await saveFile(blob, "a.png", e)).toBe("downloaded");
    const { e: e2, log: log2 } = env({ canShare: undefined, share: undefined });
    expect(await saveFile(blob, "a.png", e2)).toBe("downloaded");
    expect(log).toEqual(["download:a.png"]);
    expect(log2).toEqual(["download:a.png"]);
  });
  it("kullanıcı paylaşımı kapatırsa hiçbir şey yapılmaz", async () => {
    const { e, log } = env({ shareErrors: ["AbortError"] });
    expect(await saveFile(blob, "a.png", e)).toBe("cancelled");
    expect(log).toEqual(["share:a.png"]);
  });
  it("dokunma bayatlarsa bir kez daha dokunması istenir", async () => {
    const { e, log } = env({ shareErrors: ["NotAllowedError"] });
    expect(await saveFile(blob, "a.png", e)).toBe("shared");
    expect(log).toEqual(["share:a.png", "ask", "share:a.png"]);
  });
  it("ikinci deneme de olmazsa ya da başka hata olursa indirilir", async () => {
    const { e, log } = env({ shareErrors: ["NotAllowedError", "NotAllowedError"] });
    expect(await saveFile(blob, "a.png", e)).toBe("downloaded");
    expect(log).toEqual(["share:a.png", "ask", "share:a.png", "download:a.png"]);
    const { e: e2, log: log2 } = env({ shareErrors: ["DataError"] });
    expect(await saveFile(blob, "v.mp4", e2)).toBe("downloaded");
    expect(log2).toEqual(["share:v.mp4", "download:v.mp4"]);
  });
  it("tekrar dokunma isteğinden vazgeçilirse indirilmez", async () => {
    const { e, log } = env({ shareErrors: ["NotAllowedError"], askTap: async () => false });
    expect(await saveFile(blob, "a.png", e)).toBe("cancelled");
    expect(log).toEqual(["share:a.png"]);
  });
});
