/** Fotoğraftan sayfa (bölüm 4A): zorluk tablosu ve boyutlar. DOM'dan bağımsız (testler de kullanır). */

export type Orientation = "portrait" | "landscape" | "square";
export type DifficultyId = "easy" | "medium" | "hard";

export interface Difficulty {
  id: DifficultyId;
  label: string;
  colors: number;
  /** başlangıç min. alanı (çıktı pikseli) */
  minArea: number;
  /** hedef bölge sayısının üst sınırı */
  maxRegions: number;
}

/** Bölüm 4A tablosu. */
export const DIFFICULTIES: Difficulty[] = [
  { id: "easy", label: "Kolay", colors: 12, minArea: 1500, maxRegions: 300 },
  { id: "medium", label: "Orta", colors: 24, minArea: 600, maxRegions: 800 },
  { id: "hard", label: "Zor", colors: 37, minArea: 250, maxRegions: 1500 },
];

export const OUT_SIZES: Record<Orientation, [number, number]> = {
  portrait: [2400, 3394],
  landscape: [3394, 2400],
  square: [2400, 2400],
};

/** Bölgelerin çıkarıldığı kopyanın uzun kenarı. */
export const WORK_LONG = 1697;
export const PREVIEW_LONG = 600;
/** Önizleme ve tam sayfa aynı K-means ayarlarını kullanır ki sonuç önizlemeye benzesin. */
export const PHOTO_KMEANS = { sampleCount: 60_000, nInit: 2, seed: 0 };

/** Çıktı boyutunu uzun kenarı `long` olacak şekilde ölçekler. */
export function scaledSize(o: Orientation, long: number): [number, number] {
  const [w, h] = OUT_SIZES[o];
  const s = long / Math.max(w, h);
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}
