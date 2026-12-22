/**
 * Sayfa (kâğıt) düzeni. Birimler çizim pikseli.
 * Kâğıt A4 oranında (dikey çizimde dikey, yatayda yatay); çizim üstte, palet çizimin altında,
 * kâğıdın üzerinde. Çizim + palet sığmazsa (kare/yatay) kâğıt aşağı uzar.
 */
export interface PaletteBox {
  index: number;
  x: number;
  y: number;
  s: number;
}

export interface SheetLayout {
  sheetW: number;
  sheetH: number;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  boxes: PaletteBox[];
}

export const A4 = Math.SQRT2; // 1.41421

export function rowSplit(n: number): [number, number] {
  if (n >= 37) return [19, n - 19];
  const first = Math.ceil(n / 2);
  return [first, n - first];
}

export function makeLayout(drawW: number, drawH: number, nColors: number): SheetLayout {
  const mx = Math.round(drawW * 0.125);
  const sheetW = drawW + 2 * mx;
  const drawX = mx;
  const drawY = Math.round(drawW * 0.09);
  const gap = Math.round(drawW * 0.005);
  const s = Math.floor((drawW - 18 * gap) / 19);
  const [r1, r2] = rowSplit(nColors);
  const boxes: PaletteBox[] = [];
  const top = drawY + drawH + Math.round(drawW * 0.045);
  let idx = 0;
  [r1, r2].forEach((count, row) => {
    const rowW = count * s + (count - 1) * gap;
    const x0 = drawX + Math.round((drawW - rowW) / 2);
    for (let i = 0; i < count; i++) {
      boxes.push({ index: idx++, x: x0 + i * (s + gap), y: top + row * (s + gap), s });
    }
  });
  const last = boxes[boxes.length - 1];
  const contentBottom = last ? last.y + last.s : drawY + drawH;
  const ratio = drawW > drawH ? 1 / A4 : A4;
  const sheetH = Math.max(Math.round(sheetW * ratio), contentBottom + drawY);
  return { sheetW, sheetH, drawX, drawY, drawW, drawH, boxes };
}

export function boxAt(layout: SheetLayout, sx: number, sy: number): number {
  for (const b of layout.boxes) {
    if (sx >= b.x && sx < b.x + b.s && sy >= b.y && sy < b.y + b.s) return b.index;
  }
  return -1;
}
