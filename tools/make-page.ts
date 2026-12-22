/**
 * Görsel -> sayılarla boyama sayfa paketi (komut satırı).
 *
 *   npx tsx tools/make-page.ts girdi.png --id sonbahar-sokagi --title "Sonbahar Sokağı" --colors 37 --min-area 180
 *
 * Çıktı: public/pages/<id>/{page.json, regions.bin, lines.png, thumb.png}; public/pages/index.json güncellenir.
 * Algoritma src/pipeline/ içindedir (uygulamadaki Web Worker da aynısını kullanır).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import type { PageIndexEntry } from "../src/engine/page";
import { buildPage, type BuildResult, type RgbImage } from "../src/pipeline/build";
import { PAGE_H, PAGE_W, regionBytes, renderColored, updateIndex } from "../src/pipeline/pack";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** sRGB'ye çevirir, saydamlığı beyaza bindirir, merkezden kırparak ölçekler. */
export async function loadImage(path: string, width = PAGE_W, height = PAGE_H): Promise<RgbImage> {
  const { data, info } = await sharp(path)
    .rotate()
    .toColourspace("srgb")
    .flatten({ background: "#ffffff" })
    .resize(width, height, { fit: "cover", position: "centre", kernel: "lanczos3" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 3) throw new Error(`beklenmeyen kanal sayısı ${info.channels}`);
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

export function encodeRegions(labels: Uint16Array): Buffer {
  return gzipSync(regionBytes(labels), { level: 9 });
}

export async function writePackage(res: BuildResult, outRoot: string): Promise<string> {
  const { page, labels, lines } = res;
  const d = join(outRoot, page.id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "page.json"), JSON.stringify(page), "utf-8");
  writeFileSync(join(d, "regions.bin"), encodeRegions(labels));
  const raw = { raw: { width: page.width, height: page.height, channels: 4 as const } };
  await sharp(Buffer.from(lines.buffer, lines.byteOffset, lines.byteLength), raw).png({ compressionLevel: 9 }).toFile(join(d, "lines.png"));
  const colored = renderColored(page, labels, lines);
  await sharp(Buffer.from(colored.buffer), raw)
    .removeAlpha()
    .resize(360, 510, { fit: "inside", kernel: "lanczos3" })
    .png({ compressionLevel: 9 })
    .toFile(join(d, "thumb.png"));
  const idxPath = join(outRoot, "index.json");
  let pages: PageIndexEntry[] = [];
  if (existsSync(idxPath)) pages = JSON.parse(readFileSync(idxPath, "utf-8")).pages;
  writeFileSync(idxPath, JSON.stringify({ version: 1, pages: updateIndex(pages, page) }, null, 2), "utf-8");
  return d;
}

export interface CliArgs {
  input: string;
  id: string;
  title: string;
  colors: number;
  minArea: number;
  out: string;
}

export function parseArgs(argv: string[]): CliArgs {
  const a: Partial<CliArgs> = { colors: 37, minArea: 180, out: join(REPO, "public", "pages") };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${k} için değer eksik`);
      return x;
    };
    if (k === "--id") a.id = v();
    else if (k === "--title") a.title = v();
    else if (k === "--colors") a.colors = Number(v());
    else if (k === "--min-area") a.minArea = Number(v());
    else if (k === "--out") a.out = v();
    else if (k.startsWith("--")) throw new Error(`bilinmeyen seçenek ${k}`);
    else a.input = k;
  }
  if (!a.input || !a.id || !a.title) throw new Error("kullanım: make-page.ts girdi.png --id <id> --title <başlık> [--colors 37] [--min-area 180]");
  if (!Number.isInteger(a.colors) || a.colors! < 2 || a.colors! > 37) throw new Error("--colors 2..37 olmalı");
  if (!(a.minArea! >= 1)) throw new Error("--min-area en az 1 olmalı");
  return a as CliArgs;
}

export async function main(argv: string[], log: (s: string) => void = console.log): Promise<string> {
  const args = parseArgs(argv);
  const img = await loadImage(args.input);
  const res = buildPage(img, { id: args.id, title: args.title, colors: args.colors, minArea: args.minArea, log });
  const d = await writePackage(res, args.out);
  const regs = res.page.regions;
  const smallest = regs.reduce((m, r) => (r.area < m.area ? r : m), regs[0]);
  log(`yazıldı: ${d}`);
  log(`bölge sayısı: ${regs.length}`);
  log(`renk sayısı: ${res.page.palette.length}`);
  log(`en küçük bölge: #${smallest.id} (${smallest.area} px)`);
  return d;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const t0 = Date.now();
  main(process.argv.slice(2))
    .then(() => console.log(`süre: ${((Date.now() - t0) / 1000).toFixed(1)} sn`))
    .catch((e) => {
      console.error(`hata: ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    });
}
