import "@fontsource-variable/fraunces/wght-italic.css";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-ext-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-ext-500.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/dm-sans/latin-ext-700.css";
import { Editor } from "./screens/editor";
import { Gallery } from "./screens/gallery";
import { ImportScreen } from "./screens/import";
import { DB_BLOCKED_EVENT, DB_READY_EVENT, DB_VERSIONCHANGE_EVENT, loadPrefs, type Prefs } from "./storage/db";
import { showDialog } from "./ui/dialog";

const app = document.getElementById("app")!;
let prefs: Prefs;
let gallery: Gallery | null = null;
let importer: ImportScreen | null = null;

function showGallery(): void {
  gallery?.destroy();
  importer?.destroy();
  importer = null;
  gallery = new Gallery(app, { open: (id) => void openEditor(id), importPhoto: (f) => showImport(f) });
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
}

function showImport(file: File): void {
  gallery?.destroy();
  gallery = null;
  importer = new ImportScreen(app, { done: (id) => void openEditor(id), cancel: showGallery });
  void importer.start(file);
}

async function openEditor(id: string): Promise<void> {
  gallery?.destroy();
  gallery = null;
  importer?.destroy();
  importer = null;
  try {
    await Editor.open(app, { pageId: id, prefs, onExit: showGallery });
    if (location.hash !== `#${id}`) history.replaceState(null, "", `#${encodeURIComponent(id)}`);
  } catch (e) {
    console.error(e);
    const msg = e instanceof Error ? e.message : String(e);
    showGallery();
    await showDialog(app, `Sayfa açılamadı: ${msg}`, [{ label: "Tamam", value: "ok" }]);
  }
}

async function start(): Promise<void> {
  prefs = await loadPrefs();
  const id = decodeURIComponent(location.hash.slice(1));
  if (id) await openEditor(id);
  else showGallery();
}

// Veritabanı yükseltmesi eski sürümün açık olduğu bir sekme/uygulama yüzünden bekliyorsa söyle.
let blockedNotice: HTMLElement | null = null;
window.addEventListener(DB_BLOCKED_EVENT, () => {
  if (blockedNotice) return;
  blockedNotice = document.createElement("div");
  blockedNotice.className = "overlay";
  blockedNotice.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true"><p>Uygulama açılamıyor, çünkü eski sürümü başka bir sekmede ya da ana ekrandaki uygulamada hâlâ açık. O sekmeleri ve uygulamayı kapat; burası kendiliğinden devam eder. Devam etmezse bu sayfayı da kapatıp yeniden aç.</p></div>`;
  document.body.appendChild(blockedNotice);
});
window.addEventListener(DB_READY_EVENT, () => {
  blockedNotice?.remove();
  blockedNotice = null;
});
// Başka sekmede yeni sürüm veritabanını yükseltti: bu sekme eski koddur, yenilenmeli.
window.addEventListener(DB_VERSIONCHANGE_EVENT, () => {
  void showDialog(document.body, "Uygulama başka bir sekmede güncellendi. Devam etmek için bu sayfayı yenile.", [
    { label: "Yenile", value: "reload" },
  ]).then(() => location.reload());
});

window.addEventListener("error", (e) => console.error("beklenmeyen hata", e.error));
window.addEventListener("unhandledrejection", (e) => console.error("beklenmeyen hata", e.reason));

void start();

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch((e) => console.warn("SW kaydı başarısız", e));
  });
}
