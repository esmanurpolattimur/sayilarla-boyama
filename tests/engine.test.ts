import { describe, expect, it } from "vitest";
import { fillRegion, regionAt, regionMask } from "../src/engine/fill";
import { History, TILE, tilesForRect } from "../src/engine/history";
import { boxAt, makeLayout, rowSplit } from "../src/engine/layout";
import { decodeRegionBytes, hexToRgb, textColorFor } from "../src/engine/page";
import { Progress } from "../src/engine/progress";
import { Surface, type Rect } from "../src/engine/surface";
import { lerpState, Viewport } from "../src/engine/viewport";
import { hash, loadRealPage, rng } from "./helpers";

const PAGES = ["deniz-feneri", "dag-evi", "mercan-resifi"];

describe("bölge haritası", () => {
  it("little-endian Uint16 çözer ve boyut denetler", () => {
    const buf = new Uint8Array([0x01, 0x00, 0x34, 0x12, 0xff, 0xff, 0x00, 0x01]).buffer;
    expect(Array.from(decodeRegionBytes(buf, 2, 2))).toEqual([1, 0x1234, 0xffff, 0x0100]);
    expect(() => decodeRegionBytes(buf, 3, 2)).toThrow();
  });

  for (const id of PAGES) {
    it(`${id}: harita ile page.json tutarlı`, () => {
      const { json, map } = loadRealPage(id);
      expect(map.length).toBe(json.width * json.height);
      const area = new Uint32Array(json.regions.length);
      let maxId = 0;
      for (let i = 0; i < map.length; i++) {
        area[map[i]]++;
        if (map[i] > maxId) maxId = map[i];
      }
      expect(maxId).toBe(json.regions.length - 1);
      for (const r of json.regions) {
        expect(area[r.id]).toBe(r.area);
        expect(regionAt(map, json.width, json.height, r.label.x, r.label.y)).toBe(r.id);
        for (const [x, y] of r.samples) expect(map[y * json.width + x]).toBe(r.id);
      }
      expect(regionAt(map, json.width, json.height, -1, 5)).toBe(-1);
      expect(regionAt(map, json.width, json.height, json.width, 5)).toBe(-1);
    });
  }
});

describe("doldurma", () => {
  it("sızıntı yok: yalnızca bölgenin pikselleri değişir", () => {
    const { json, map } = loadRealPage("mercan-resifi");
    const s = new Surface(json.width, json.height);
    const R = rng(7);
    for (let k = 0; k < 25; k++) {
      const region = json.regions[Math.floor(R() * json.regions.length)];
      const before = s.data.slice();
      fillRegion(s, map, region, [10, 200, 30, 255]);
      let changedOutside = 0;
      let insideWrong = 0;
      for (let i = 0; i < map.length; i++) {
        const p = i * 4;
        if (map[i] === region.id) {
          if (s.data[p] !== 10 || s.data[p + 1] !== 200 || s.data[p + 2] !== 30 || s.data[p + 3] !== 255) insideWrong++;
        } else if (
          s.data[p] !== before[p] ||
          s.data[p + 1] !== before[p + 1] ||
          s.data[p + 2] !== before[p + 2] ||
          s.data[p + 3] !== before[p + 3]
        ) {
          changedOutside++;
        }
      }
      expect(insideWrong).toBe(0);
      expect(changedOutside).toBe(0);
    }
  });

  it("maske bölge alanına eşit", () => {
    const { json, map } = loadRealPage("dag-evi");
    for (const r of json.regions.slice(0, 20)) {
      const { data } = regionMask(map, json.width, r);
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]) n++;
      expect(n).toBe(r.area);
    }
  });
});

describe("geri alma", () => {
  it("karolar 256 px ve kenarda kırpılır", () => {
    const t = tilesForRect({ x: 250, y: 0, w: 20, h: 10 }, 300, 300);
    expect(t).toEqual([
      { x: 0, y: 0, w: TILE, h: TILE },
      { x: 256, y: 0, w: 44, h: TILE },
    ]);
    expect(tilesForRect({ x: -50, y: -50, w: 10, h: 10 }, 300, 300)).toEqual([]);
  });

  it("50 işlem geri alınıp yinelenince görüntü aynı", () => {
    const { json, map } = loadRealPage("mercan-resifi");
    const s = new Surface(json.width, json.height);
    const h = new History<number>(s);
    const R = rng(42);
    const states: string[] = [hash(s.data)];
    for (let k = 0; k < 50; k++) {
      if (k % 3 === 2) {
        // fırça benzeri: rastgele dikdörtgen
        const rect: Rect = {
          x: Math.floor(R() * (json.width - 300)),
          y: Math.floor(R() * (json.height - 300)),
          w: 20 + Math.floor(R() * 280),
          h: 20 + Math.floor(R() * 280),
        };
        const tiles = h.capture(rect);
        const c = Math.floor(R() * 255);
        for (let y = rect.y; y < rect.y + rect.h; y++)
          for (let x = rect.x; x < rect.x + rect.w; x++) {
            const p = (y * json.width + x) * 4;
            s.data[p] = c;
            s.data[p + 1] = 255 - c;
            s.data[p + 2] = 99;
            s.data[p + 3] = 128 + (c >> 1);
          }
        h.commit(tiles, k);
      } else {
        const region = json.regions[Math.floor(R() * json.regions.length)];
        const [x0, y0, x1, y1] = region.bbox;
        const tiles = h.capture({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
        fillRegion(s, map, region, [Math.floor(R() * 255), Math.floor(R() * 255), 7, 255]);
        h.commit(tiles, k);
      }
      states.push(hash(s.data));
    }
    const final = states[50];
    for (let k = 50; k > 0; k--) {
      const res = h.undo();
      expect(res?.meta).toBe(k - 1);
      expect(hash(s.data)).toBe(states[k - 1]);
    }
    expect(h.canUndo).toBe(false);
    expect(hash(s.data)).toBe(states[0]);
    for (let k = 1; k <= 50; k++) {
      h.redo();
      expect(hash(s.data)).toBe(states[k]);
    }
    expect(hash(s.data)).toBe(final);
  }, 180_000);

  it("yeni işlem yinele yığınını temizler", () => {
    const s = new Surface(64, 64);
    const h = new History<string>(s);
    h.commit(h.capture({ x: 0, y: 0, w: 4, h: 4 }), "a");
    h.commit(h.capture({ x: 0, y: 0, w: 4, h: 4 }), "b");
    h.undo();
    expect(h.canRedo).toBe(true);
    h.commit(h.capture({ x: 0, y: 0, w: 4, h: 4 }), "c");
    expect(h.canRedo).toBe(false);
    expect(h.undoCount).toBe(2);
  });

  it("bellek sınırı aşılınca en eski adım silinir", () => {
    const s = new Surface(512, 512);
    const tileBytes = TILE * TILE * 4;
    const h = new History<number>(s, tileBytes * 3);
    for (let i = 0; i < 6; i++) h.commit(h.capture({ x: 0, y: 0, w: 10, h: 10 }), i);
    expect(h.memoryBytes).toBeLessThanOrEqual(tileBytes * 3);
    expect(h.undoCount).toBe(3);
    expect(h.dropped).toBe(3);
    // geri alma, yinele için sonraki hâli de sakladığından sınır yine korunur
    expect(h.undo()?.meta).toBe(5);
    expect(h.memoryBytes).toBeLessThanOrEqual(tileBytes * 3);
  });
});

describe("ilerleme", () => {
  const { json, map } = loadRealPage("deniz-feneri");

  function paintAll(s: Surface, except: number[] = []) {
    for (const r of json.regions) {
      if (except.includes(r.id)) continue;
      const [cr, cg, cb] = hexToRgb(json.palette[r.color].hex);
      fillRegion(s, map, r, [cr, cg, cb, 255]);
    }
  }
  const all = [{ x: 0, y: 0, w: json.width, h: json.height }];

  it("boş katmanda hiçbir bölge (beyazlar dahil) tamam sayılmaz", () => {
    const s = new Surface(json.width, json.height);
    const p = new Progress(json, s);
    p.recomputeAll();
    expect(p.completeArea).toBe(0);
    expect(p.percent()).toBe(0);
  });

  it("%100 yalnızca tüm bölgeler tamamsa; silince düşer", () => {
    const s = new Surface(json.width, json.height);
    const p = new Progress(json, s);
    const smallest = [...json.regions].sort((a, b) => a.area - b.area)[0];
    paintAll(s, [smallest.id]);
    p.updateRects(all);
    expect(p.isFinished()).toBe(false);
    expect(p.percent()).toBeLessThan(100);
    expect(p.percent()).toBe(99); // kalan alan çok küçük olsa da 100 yazılmaz
    const [cr, cg, cb] = hexToRgb(json.palette[smallest.color].hex);
    fillRegion(s, map, smallest, [cr, cg, cb, 255]);
    const res = p.updateRects([{ x: smallest.bbox[0], y: smallest.bbox[1], w: 1, h: 1 }]);
    expect(res.completed).toEqual([smallest.id]);
    expect(p.percent()).toBe(100);
    // sil
    const big = [...json.regions].sort((a, b) => b.area - a.area)[0];
    fillRegion(s, map, big, [0, 0, 0, 0]);
    const r2 = p.updateRects([{ x: big.bbox[0], y: big.bbox[1], w: big.bbox[2] - big.bbox[0], h: big.bbox[3] - big.bbox[1] }]);
    expect(r2.reverted).toEqual([big.id]);
    expect(p.percent()).toBeLessThan(100);
    expect(p.percent()).toBe(Math.floor(((p.totalArea - big.area) / p.totalArea) * 100));
  });

  it("yanlış renk ve düşük alfa tamamlanmayı geri alır; tolerans 6", () => {
    const s = new Surface(json.width, json.height);
    const p = new Progress(json, s);
    const r = json.regions[0];
    const [cr, cg, cb] = hexToRgb(json.palette[r.color].hex);
    const rect = [{ x: r.bbox[0], y: r.bbox[1], w: r.bbox[2] - r.bbox[0] + 1, h: r.bbox[3] - r.bbox[1] + 1 }];
    const t = (v: number, d: number) => Math.max(0, Math.min(255, v + d));
    fillRegion(s, map, r, [t(cr, 6), t(cg, -6), t(cb, 6), 250]);
    p.updateRects(rect);
    expect(p.complete[r.id]).toBe(1);
    fillRegion(s, map, r, [t(cr, cr > 128 ? -20 : 20), cg, cb, 255]);
    p.updateRects(rect);
    expect(p.complete[r.id]).toBe(0);
    fillRegion(s, map, r, [cr, cg, cb, 200]);
    p.updateRects(rect);
    expect(p.complete[r.id]).toBe(0);
  });

  it("kontrol noktalarının %95'i yeterli", () => {
    const s = new Surface(json.width, json.height);
    const p = new Progress(json, s);
    const r = json.regions.find((x) => x.samples.length === 64)!;
    const [cr, cg, cb] = hexToRgb(json.palette[r.color].hex);
    fillRegion(s, map, r, [cr, cg, cb, 255]);
    // 3 noktayı boz (64 * 0.05 = 3.2 -> 61 gerekli)
    for (const [x, y] of r.samples.slice(0, 3)) s.data[(y * json.width + x) * 4 + 3] = 0;
    expect(p.checkRegion(r.id)).toBe(true);
    for (const [x, y] of r.samples.slice(3, 4)) s.data[(y * json.width + x) * 4 + 3] = 0;
    expect(p.checkRegion(r.id)).toBe(false);
  });

  it("renk tamamlanınca colorDone; sonraki boşluk en yakın bölge", () => {
    const s = new Surface(json.width, json.height);
    const p = new Progress(json, s);
    const color = json.regions[0].color;
    const ofColor = json.regions.filter((r) => r.color === color);
    const near = ofColor[ofColor.length - 1].label;
    expect(p.nextGap(color, near)).toBe(ofColor[ofColor.length - 1].id);
    for (const r of ofColor) {
      const [cr, cg, cb] = hexToRgb(json.palette[color].hex);
      fillRegion(s, map, r, [cr, cg, cb, 255]);
    }
    p.updateRects(all);
    expect(p.colorDone(color)).toBe(true);
    expect(p.nextGap(color, near)).toBe(-1);
  });
});

describe("düzen ve görünüm", () => {
  it("palet: 37 renkte 19 + 18, azsa eşit bölünür", () => {
    expect(rowSplit(37)).toEqual([19, 18]);
    expect(rowSplit(12)).toEqual([6, 6]);
    expect(rowSplit(24)).toEqual([12, 12]);
    const L = makeLayout(2400, 3394, 37);
    expect(L.boxes.length).toBe(37);
    expect(L.sheetH / L.sheetW).toBeCloseTo(Math.SQRT2, 2);
    const last = L.boxes[36];
    expect(last.y + last.s).toBeLessThan(L.sheetH);
    expect(L.boxes[0].y).toBeGreaterThan(L.drawY + L.drawH);
    expect(boxAt(L, L.boxes[5].x + 2, L.boxes[5].y + 2)).toBe(5);
    expect(boxAt(L, 0, 0)).toBe(-1);
  });

  it("yatay ve kare çizimde kâğıt yönü uyar, palet kâğıda sığar", () => {
    for (const [w, h] of [[3394, 2400], [2400, 2400]]) {
      const L = makeLayout(w, h, 37);
      const last = L.boxes[36];
      expect(last.y + last.s).toBeLessThan(L.sheetH);
      expect(L.drawY + L.drawH).toBeLessThan(L.boxes[0].y);
    }
    const land = makeLayout(3394, 2400, 24);
    expect(land.sheetW).toBeGreaterThan(land.sheetH * 0.9); // dikey A4 değil
  });

  it("yazı rengi: açıkta koyu, koyuda beyaz", () => {
    expect(textColorFor("#FFFFFF")).toBe("#2A2A2A");
    expect(textColorFor("#FFD93B")).toBe("#2A2A2A");
    expect(textColorFor("#1B1B22")).toBe("#FFFFFF");
    expect(textColorFor("#1F4E8C")).toBe("#FFFFFF");
  });

  it("jest: parmakların orta noktası altındaki nokta sabit kalır", () => {
    const v = new Viewport(3000, 4243);
    v.screenW = 1000;
    v.screenH = 800;
    v.fit();
    const start = v.snapshot();
    const a0 = { x: 400, y: 400 };
    const b0 = { x: 600, y: 400 };
    const anchor = v.toPage({ x: 500, y: 400 });
    const a1 = { x: 380, y: 450 };
    const b1 = { x: 660, y: 520 };
    v.applyGesture(start, a0, b0, a1, b1);
    const m1 = v.toScreen(anchor);
    expect(m1.x).toBeCloseTo(520, 5);
    expect(m1.y).toBeCloseTo(485, 5);
    expect(v.rot).not.toBe(0);
    const back = v.toPage(v.toScreen({ x: 123, y: 456 }));
    expect(back.x).toBeCloseTo(123, 6);
    expect(back.y).toBeCloseTo(456, 6);
  });

  it("yakınlaştırma sınırları: sığdır .. 12x", () => {
    const v = new Viewport(3000, 4243);
    v.screenW = 1000;
    v.screenH = 800;
    v.fit();
    v.zoomAt({ x: 500, y: 400 }, 1e6);
    expect(v.scale).toBe(12);
    v.zoomAt({ x: 500, y: 400 }, 1e-6);
    expect(v.scale).toBeCloseTo(v.fitScale(), 10);
    const s = lerpState({ scale: 1, rot: 0, tx: 0, ty: 0 }, { scale: 4, rot: 0, tx: 10, ty: 0 }, 0.5);
    expect(s.scale).toBeCloseTo(2, 10);
  });
});
