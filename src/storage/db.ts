/**
 * IndexedDB kaydı. Sunucu ve hesap yok.
 * saves: sayfa başına boyama durumu; prefs: genel ayarlar;
 * userPages: kullanıcının fotoğraflarından üretilen sayfa paketleri (fotoğrafın kendisi saklanmaz).
 */
import type { PageJson } from "../engine/page";
export const SAVE_FORMAT = 1;

export type LogEntry =
  | {
      t: "stroke";
      color: string;
      size: number; // px
      opacity: number;
      eraser: boolean;
      mode: "free" | "assisted";
      region: number; // yardımlı modda kırpılan bölge, yoksa -1
      pts: number[]; // x, y, basınç (düz dizi)
    }
  | { t: "fill"; region: number; color: string; x: number; y: number }
  | { t: "clear"; region: number; x: number; y: number }; // silgiyle bölge temizleme

export interface SaveRecord {
  id: string; // sayfa kimliği
  format: number;
  pageVersion: number;
  /** sayfanın bölge yapısının imzası (pageSignature); sayfa yeniden üretilince değişir */
  pageSig?: string;
  paint: Blob; // PNG
  thumb: Blob | null;
  completed: number[];
  percent: number;
  log: LogEntry[];
  selectedColor: number;
  brush: { sizePct: number; opacity: number; tool: "brush" | "eraser" };
  updatedAt: number;
}

export interface Prefs {
  leftHanded: boolean;
  sound: boolean;
  hideLines: boolean;
  highlight: boolean;
  assisted: boolean;
  penUsed: boolean;
  miniPalette: { open: boolean; x: number; y: number };
  /** Atölye arayüzündeki ahşap palet gizlendi mi (varsayılan: görünür). */
  paletteHidden: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  leftHanded: false,
  sound: false,
  hideLines: false,
  highlight: false,
  assisted: false,
  penUsed: false,
  miniPalette: { open: false, x: -1, y: -1 },
  paletteHidden: false,
};

const DB_NAME = "sayilarla-boyama";
const DB_VERSION = 2;

let dbPromise: Promise<IDBDatabase> | null = null;

export const DB_BLOCKED_EVENT = "sb-db-blocked";
export const DB_READY_EVENT = "sb-db-ready";
export const DB_VERSIONCHANGE_EVENT = "sb-db-versionchange";

export function openDb(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("saves")) db.createObjectStore("saves", { keyPath: "id" });
      if (!db.objectStoreNames.contains("prefs")) db.createObjectStore("prefs");
      if (!db.objectStoreNames.contains("userPages")) db.createObjectStore("userPages", { keyPath: "id" });
    };
    // Eski sürüm başka sekmede açıksa yükseltme bekler: kullanıcıya söylenebilsin diye haber ver.
    req.onblocked = () => {
      if (typeof window !== "undefined") window.dispatchEvent(new Event(DB_BLOCKED_EVENT));
    };
    // Başka bir sekmenin bekleyen yükseltmesinin arkasında kuyrukta kalınırsa onblocked hiç gelmez:
    // 3 sn içinde açılmazsa yine haber ver.
    const slow = typeof window !== "undefined" ? window.setTimeout(() => window.dispatchEvent(new Event(DB_BLOCKED_EVENT)), 3000) : 0;
    req.addEventListener("success", () => clearTimeout(slow));
    req.addEventListener("error", () => clearTimeout(slow));
    req.onsuccess = () => {
      const db = req.result;
      // Başka sekmede daha yeni bir sürüm yükseltme isterse bağlantıyı bırak, onu bekletme.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
        if (typeof window !== "undefined") window.dispatchEvent(new Event(DB_VERSIONCHANGE_EVENT));
      };
      if (typeof window !== "undefined") window.dispatchEvent(new Event(DB_READY_EVENT));
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export class SaveError extends Error {}

/** Bölge yapısının kısa imzası: kayıttaki bölge kimlikleri bu sayfaya ait mi? */
export function pageSignature(page: { width: number; height: number; regions: { area: number; bbox: number[]; color: number }[] }): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h = Math.imul(h ^ (v & 0xffff), 16777619);
    h = Math.imul(h ^ (v >>> 16), 16777619);
  };
  mix(page.width);
  mix(page.height);
  mix(page.regions.length);
  for (const r of page.regions) {
    mix(r.area);
    mix(r.color);
    for (const b of r.bbox) mix(b);
  }
  return (h >>> 0).toString(36);
}

/** Kaydı okur ve doğrular; bozuksa SaveError fırlatır. */
export async function loadSave(id: string, pageVersion: number): Promise<SaveRecord | null> {
  const rec = (await tx("saves", "readonly", (s) => s.get(id))) as SaveRecord | undefined;
  if (!rec) return null;
  if (rec.format !== SAVE_FORMAT || rec.pageVersion !== pageVersion) {
    throw new SaveError("Kayıt bu sayfa sürümüyle uyuşmuyor.");
  }
  if (!(rec.paint instanceof Blob) || !Array.isArray(rec.log) || !Array.isArray(rec.completed)) {
    throw new SaveError("Kayıt bozuk.");
  }
  return rec;
}

export async function getSaveSummary(id: string): Promise<Pick<SaveRecord, "thumb" | "percent" | "updatedAt"> | null> {
  try {
    const rec = (await tx("saves", "readonly", (s) => s.get(id))) as SaveRecord | undefined;
    if (!rec) return null;
    return { thumb: rec.thumb instanceof Blob ? rec.thumb : null, percent: Number(rec.percent) || 0, updatedAt: rec.updatedAt };
  } catch {
    return null;
  }
}

export async function getRawSave(id: string): Promise<SaveRecord | undefined> {
  return (await tx("saves", "readonly", (s) => s.get(id))) as SaveRecord | undefined;
}

export function putSave(rec: SaveRecord): Promise<IDBValidKey> {
  return tx("saves", "readwrite", (s) => s.put(rec));
}

export function deleteSave(id: string): Promise<undefined> {
  return tx("saves", "readwrite", (s) => s.delete(id));
}

export async function loadPrefs(): Promise<Prefs> {
  try {
    const v = (await tx("prefs", "readonly", (s) => s.get("prefs"))) as Partial<Prefs> | undefined;
    return { ...DEFAULT_PREFS, ...(v ?? {}), miniPalette: { ...DEFAULT_PREFS.miniPalette, ...(v?.miniPalette ?? {}) } };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: Prefs): Promise<IDBValidKey> {
  return tx("prefs", "readwrite", (s) => s.put(p, "prefs"));
}

// ------------------------------------------------------------------ kullanıcı sayfaları

export interface UserPageRecord {
  id: string; // "u-" ile başlar
  page: PageJson;
  regions: Blob; // gzip'li little-endian Uint16
  lines: Blob; // PNG
  thumb: Blob; // PNG
  createdAt: number;
}

export const USER_PAGE_PREFIX = "u-";

export function isUserPageId(id: string): boolean {
  return id.startsWith(USER_PAGE_PREFIX);
}

export function newUserPageId(): string {
  return USER_PAGE_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** Depolama dolu: sayfa kaydedilmedi. */
export class StorageFullError extends Error {}

function isQuota(e: unknown): boolean {
  const n = (e as { name?: string } | null)?.name;
  return n === "QuotaExceededError" || n === "NS_ERROR_DOM_QUOTA_REACHED";
}

export async function putUserPage(rec: UserPageRecord): Promise<void> {
  try {
    await tx("userPages", "readwrite", (s) => s.put(rec));
  } catch (e) {
    if (isQuota(e)) throw new StorageFullError("Cihazda yer kalmadı.");
    throw e;
  }
}

export async function getUserPage(id: string): Promise<UserPageRecord | undefined> {
  return (await tx("userPages", "readonly", (s) => s.get(id))) as UserPageRecord | undefined;
}

/** En yeni önce. */
export async function listUserPages(): Promise<UserPageRecord[]> {
  try {
    const all = (await tx("userPages", "readonly", (s) => s.getAll())) as UserPageRecord[];
    return all.filter((r) => r && r.page && r.id).sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function renameUserPage(id: string, title: string): Promise<void> {
  const rec = await getUserPage(id);
  if (!rec) return;
  rec.page = { ...rec.page, title };
  await putUserPage(rec);
}

/** Sayfayı ve ona ait bütün verileri (boyama kaydı dahil) tek işlemde siler. */
export function deleteUserPage(id: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction(["userPages", "saves"], "readwrite");
        t.objectStore("userPages").delete(id);
        t.objectStore("saves").delete(id);
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}
