import { defineConfig, type Plugin } from "vite";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Derlemede sw.js üretir: sw/sw.template.js içine uygulama kabuğunun dosya listesi + sürüm gömülür.
 * Sayfa paketleri (pages/<id>/) açıldıkça çalışma anında önbelleğe girer.
 */
function precacheManifest(): Plugin {
  return {
    name: "precache-manifest",
    apply: "build",
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
      const pub: string[] = [];
      const walk = (dir: string, rel: string) => {
        for (const n of readdirSync(dir)) {
          const p = join(dir, n);
          const r = rel ? `${rel}/${n}` : n;
          if (statSync(p).isDirectory()) {
            if (r !== "pages") walk(p, r);
          } else pub.push(r);
        }
      };
      walk("public", "");
      const list = ["./", ...files.map((f) => "./" + f), ...pub.map((f) => "./" + f), "./pages/index.json"];
      const version = Date.now().toString(36);
      const manifest = JSON.stringify({ version, files: [...new Set(list)] });
      const tpl = readFileSync("sw/sw.template.js", "utf-8");
      // sw.js her derlemede değişir -> tarayıcı yeni sürümü fark eder
      this.emitFile({ type: "asset", fileName: "sw.js", source: tpl.replace("__PRECACHE__", manifest) });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [precacheManifest()],
  build: { target: "es2022", sourcemap: false },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
} as any);
