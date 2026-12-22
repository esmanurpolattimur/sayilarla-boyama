"""Özgün örnek illüstrasyonları kodla üretir (düz renkli, gölgesiz).

Çıktılar tools/art/out/ altına yazılır:
  kolay-deniz-feneri.png   (12 renk)
  orta-dag-evi.png         (24 renk)
  zor-mercan-resifi.png    (37 renk)

Bu çizimler tamamen bu depoya aittir; hiçbir dış görselden izlenmemiştir.
"""
from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

W, H = 2400, 3394
OUT = Path(__file__).parent / "out"


def hexrgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def ellipse(d: ImageDraw.ImageDraw, cx, cy, rx, ry, fill):
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=fill)


def poly(d: ImageDraw.ImageDraw, pts, fill):
    d.polygon([(float(x), float(y)) for x, y in pts], fill=fill)


def wave_band(d, y0, amp, period, phase, fill, bottom=H):
    pts = [(0, bottom)]
    for x in range(0, W + 21, 20):
        pts.append((x, y0 + amp * math.sin((x / period) * 2 * math.pi + phase)))
    pts.append((W, bottom))
    poly(d, pts, fill)


# ---------------------------------------------------------------- kolay
def deniz_feneri() -> Image.Image:
    P = {
        "gok": "#BFE3F5", "gunes": "#FFD23F", "bulut": "#FFFFFF",
        "deniz1": "#3A86C8", "deniz2": "#1F4E8C", "kaya": "#7A7470",
        "cimen": "#6DBE45", "kirmizi": "#D7263D", "beyaz": "#F5F1E6",
        "cati": "#2E2B3A", "pencere": "#FFE9A8", "kum": "#E8C07D",
    }
    C = {k: hexrgb(v) for k, v in P.items()}
    im = Image.new("RGB", (W, H), C["gok"])
    d = ImageDraw.Draw(im)
    ellipse(d, 1850, 600, 260, 260, C["gunes"])
    for cx, cy, s in [(500, 520, 1.0), (1250, 900, 0.8), (700, 1300, 0.6)]:
        for dx, dy, r in [(-160, 20, 120), (0, -40, 170), (170, 10, 130), (60, 60, 140)]:
            ellipse(d, cx + dx * s, cy + dy * s, r * s, r * s * 0.8, C["bulut"])
    wave_band(d, 2150, 30, 700, 0.0, C["deniz1"])
    wave_band(d, 2500, 40, 600, 1.3, C["deniz2"])
    wave_band(d, 2850, 35, 500, 2.1, C["deniz1"])
    # ada
    poly(d, [(0, 2350), (300, 2100), (900, 2050), (1500, 2200), (1700, 2450), (0, 2600)], C["kaya"])
    poly(d, [(0, 2250), (250, 2080), (850, 2020), (1400, 2130), (1300, 2250), (700, 2300), (0, 2400)], C["cimen"])
    poly(d, [(0, 3100), (900, 3000), (1600, 3150), (W, 3080), (W, H), (0, H)], C["kum"])
    # fener gövdesi (şeritli)
    top_y, bot_y = 900, 2130
    for i in range(6):
        y0 = top_y + (bot_y - top_y) * i / 6
        y1 = top_y + (bot_y - top_y) * (i + 1) / 6
        def xw(y):  # gövde aşağı doğru genişler
            t = (y - top_y) / (bot_y - top_y)
            return 170 + 110 * t
        cx = 820
        poly(d, [(cx - xw(y0), y0), (cx + xw(y0), y0), (cx + xw(y1), y1), (cx - xw(y1), y1)],
             C["kirmizi"] if i % 2 == 0 else C["beyaz"])
    d.rectangle([600, 860, 1040, 910], fill=C["cati"])
    d.rectangle([660, 640, 980, 860], fill=C["pencere"])
    for x in (740, 820, 900):
        d.rectangle([x - 8, 640, x + 8, 860], fill=C["cati"])
    poly(d, [(620, 640), (1020, 640), (820, 430)], C["kirmizi"])
    ellipse(d, 820, 420, 40, 40, C["cati"])
    for y in (1150, 1560, 1960):
        d.rectangle([790, y - 60, 850, y + 40], fill=C["pencere"])
    # tekne
    poly(d, [(1500, 2700), (2150, 2700), (2050, 2850), (1600, 2850)], C["kirmizi"])
    d.rectangle([1810, 2250, 1840, 2700], fill=C["cati"])
    poly(d, [(1850, 2270), (1850, 2660), (2150, 2660)], C["beyaz"])
    poly(d, [(1800, 2320), (1800, 2660), (1580, 2660)], C["pencere"])
    return im, P


# ---------------------------------------------------------------- orta
def dag_evi() -> Image.Image:
    P = {
        "gok1": "#CDE7F7", "gok2": "#9FCDEB", "dag1": "#7F8FB5", "dag2": "#56648F",
        "kar": "#FAFAFA", "tepe1": "#8CC56B", "tepe2": "#4F9A45", "agac1": "#2F6B3A",
        "agac2": "#1D4A2C", "govde": "#6B4226", "duvar": "#E9C98F", "duvar2": "#C9974F",
        "cati": "#A8322D", "cati2": "#6E1F1E", "kapi": "#4A2B1A", "cam": "#FFE27A",
        "cicek1": "#F25C9A", "cicek2": "#FFFFFF", "cicek3": "#8E5BD0", "yol": "#D9CDB8",
        "tas": "#9A948C", "gunes": "#FFB347", "kus": "#2B2B33", "nehir": "#3F8FD6",
    }
    # "cicek2" beyaz ile "kar" çok yakın olur; çiçek ortası için farklı bir ton
    P["cicek2"] = "#FFF07A"
    C = {k: hexrgb(v) for k, v in P.items()}
    rnd = random.Random(7)
    im = Image.new("RGB", (W, H), C["gok1"])
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, 500], fill=C["gok2"])
    ellipse(d, 1900, 420, 200, 200, C["gunes"])
    # dağlar
    poly(d, [(-200, 1700), (500, 700), (1100, 1500), (1500, 900), (2100, 1400), (2600, 1100), (2600, 1800), (-200, 1800)], C["dag1"])
    poly(d, [(500, 700), (380, 860), (470, 830), (540, 900), (610, 820), (660, 880)], C["kar"])
    poly(d, [(1500, 900), (1400, 1020), (1470, 1000), (1530, 1060), (1590, 990), (1630, 1030)], C["kar"])
    poly(d, [(-200, 1900), (300, 1250), (900, 1800), (1700, 1300), (2600, 1850), (2600, 2000), (-200, 2000)], C["dag2"])
    # tepeler
    wave_band(d, 1850, 80, 1600, 0.4, C["tepe1"])
    wave_band(d, 2500, 70, 1300, 2.0, C["tepe2"])
    # nehir
    pts_l, pts_r = [], []
    for i in range(0, 31):
        y = 1950 + (H - 1950) * i / 30
        cx = 1750 + 250 * math.sin(i / 5.0)
        w = 40 + 260 * i / 30
        pts_l.append((cx - w, y)); pts_r.append((cx + w, y))
    poly(d, pts_l + pts_r[::-1], C["nehir"])
    # yol
    pts_l, pts_r = [], []
    for i in range(0, 31):
        y = 2350 + (H - 2350) * i / 30
        cx = 900 - 300 * math.sin(i / 8.0)
        w = 50 + 200 * i / 30
        pts_l.append((cx - w, y)); pts_r.append((cx + w, y))
    poly(d, pts_l + pts_r[::-1], C["yol"])
    for _ in range(14):
        x = rnd.randint(500, 1300); y = rnd.randint(2500, 3300)
        ellipse(d, x, y, rnd.randint(30, 55), rnd.randint(20, 35), C["tas"])
    # ev
    d.rectangle([700, 1750, 1350, 2350], fill=C["duvar"])
    d.rectangle([1350, 1850, 1600, 2350], fill=C["duvar2"])
    poly(d, [(620, 1780), (1025, 1400), (1430, 1780)], C["cati"])
    poly(d, [(1025, 1400), (1430, 1780), (1660, 1880), (1280, 1500)], C["cati2"])
    d.rectangle([950, 2050, 1100, 2350], fill=C["kapi"])
    for x0 in (770, 1170):
        d.rectangle([x0, 1880, x0 + 120, 2010], fill=C["cam"])
    d.rectangle([1420, 1950, 1530, 2060], fill=C["cam"])
    d.rectangle([1150, 1450, 1230, 1600], fill=C["tas"])
    # ağaçlar
    for x, y, s in [(250, 2150, 1.0), (430, 2250, 0.8), (2100, 2050, 1.1), (2250, 2250, 0.9), (1950, 2350, 0.7)]:
        d.rectangle([x - 25 * s, y, x + 25 * s, y + 220 * s], fill=C["govde"])
        for k, col in enumerate([C["agac2"], C["agac1"], C["agac2"]]):
            yy = y - k * 130 * s
            poly(d, [(x - 170 * s, yy + 60 * s), (x + 170 * s, yy + 60 * s), (x, yy - 220 * s)], col)
    # çiçekler
    for _ in range(26):
        x = rnd.randint(100, 2300); y = rnd.randint(2650, 3300)
        if 1300 < x < 2200:
            continue
        col = rnd.choice([C["cicek1"], C["cicek3"], C["kar"]])
        for a in range(5):
            ang = a * 2 * math.pi / 5
            ellipse(d, x + 38 * math.cos(ang), y + 38 * math.sin(ang), 30, 30, col)
        ellipse(d, x, y, 24, 24, C["cicek2"])
    # kuşlar
    for x, y in [(600, 350), (760, 430), (1100, 300)]:
        poly(d, [(x - 70, y - 20), (x, y + 10), (x + 70, y - 20), (x, y + 30)], C["kus"])
    return im, P


# ---------------------------------------------------------------- zor
def mercan_resifi() -> Image.Image:
    P = {
        "su1": "#D7F0F7", "su2": "#A9DCEB", "su3": "#6BBAD6", "su4": "#2F7FB0", "su5": "#1C4E80",
        "isik": "#F2FBFF", "kum1": "#F1D9A7", "kum2": "#D9B77A", "tas1": "#8C8A93", "tas2": "#5C5966",
        "yosun1": "#9BD36A", "yosun2": "#4CA64C", "yosun3": "#2A6E3F", "petrol": "#1F7A7A",
        "mercan1": "#FF7F6E", "mercan2": "#E2405A", "mercan3": "#B0284C", "mercan4": "#FFA9C6",
        "mor1": "#9D6FD8", "mor2": "#5B3A8E", "lila": "#C9B6E8",
        "turuncu1": "#FF9A2E", "turuncu2": "#E86A17", "sari": "#FFD93B", "limon": "#F6F08A",
        "kirmizi": "#C8202E", "bordo": "#701A2A", "kahve": "#6A4024", "koyukahve": "#3B2416",
        "siyah": "#1B1B22", "lacivert": "#1E2A5A", "gece": "#2B2F4F", "ten": "#F0C2A0",
        "pembe": "#F05FA0", "mavi": "#2E9BE6", "turkuaz": "#3CCFC0", "gri": "#C4C6CC",
    }
    C = {k: hexrgb(v) for k, v in P.items()}
    rnd = random.Random(11)
    im = Image.new("RGB", (W, H), C["su2"])
    d = ImageDraw.Draw(im)
    bands = ["su1", "su2", "su3", "su4", "su5"]
    for i, b in enumerate(bands):
        d.rectangle([0, i * 450, W, (i + 1) * 450 + 4000 * (i == 4)], fill=C[b])
    # ışık hüzmeleri
    for x in (300, 900, 1600, 2100):
        poly(d, [(x, 0), (x + 160, 0), (x + 420, 1500), (x + 260, 1500)], C["isik"])
    # zemin
    wave_band(d, 2500, 60, 900, 0.3, C["kum2"])
    wave_band(d, 2700, 50, 700, 1.7, C["kum1"])
    # kayalar
    for cx, cy, rx, ry, col in [(400, 2550, 420, 300, "tas2"), (2050, 2500, 450, 330, "tas1"),
                                 (1200, 2700, 300, 170, "tas1"), (1800, 2850, 250, 140, "tas2")]:
        ellipse(d, cx, cy, rx, ry, C[col])
    # yosunlar
    for x0, col in [(150, "yosun2"), (330, "yosun1"), (2250, "yosun3"), (2120, "petrol"), (1000, "yosun2"), (1550, "yosun1")]:
        pts_l, pts_r = [], []
        hgt = rnd.randint(900, 1400)
        for i in range(21):
            y = 2700 - hgt * i / 20
            x = x0 + 70 * math.sin(i / 3.0 + x0)
            w = 45 * (1 - i / 22)
            pts_l.append((x - w, y)); pts_r.append((x + w, y))
        poly(d, pts_l + pts_r[::-1], C[col])
    # mercanlar (dallı)
    def branch(x, y, ang, ln, wd, col, depth):
        x2 = x + ln * math.cos(ang); y2 = y - ln * math.sin(ang)
        d.line([(x, y), (x2, y2)], fill=col, width=int(wd))
        ellipse(d, x2, y2, wd / 2, wd / 2, col)
        if depth > 0:
            for da in (-0.45, 0.4):
                branch(x2, y2, ang + da + rnd.uniform(-0.1, 0.1), ln * 0.72, wd * 0.78, col, depth - 1)
    for x, col in [(650, "mercan1"), (1450, "mercan2"), (1900, "mor1"), (850, "turuncu2")]:
        branch(x, 2780, math.pi / 2 + rnd.uniform(-0.2, 0.2), 330, 70, C[col], 3)
    # yuvarlak mercanlar
    for cx, cy, r, col, dot in [(1150, 2950, 170, "mercan3", "mercan4"), (300, 3050, 200, "mor2", "lila"),
                                 (2100, 3000, 190, "sari", "turuncu1"), (1650, 3150, 150, "mercan4", "mercan2")]:
        ellipse(d, cx, cy, r, r * 0.8, C[col])
        for a in range(8):
            ang = a * math.pi / 4
            ellipse(d, cx + r * 0.55 * math.cos(ang), cy + r * 0.45 * math.sin(ang), r * 0.16, r * 0.16, C[dot])
    # deniz yıldızı
    def star(cx, cy, r, col, inner):
        pts = []
        for i in range(10):
            ang = -math.pi / 2 + i * math.pi / 5
            rr = r if i % 2 == 0 else r * 0.45
            pts.append((cx + rr * math.cos(ang), cy + rr * math.sin(ang)))
        poly(d, pts, col)
        ellipse(d, cx, cy, r * 0.18, r * 0.18, inner)
    star(700, 3250, 140, C["turuncu1"], C["limon"])
    star(1900, 3280, 110, C["pembe"], C["ten"])
    # balıklar
    def fish(cx, cy, s, body, fin, stripe, flip=False):
        sgn = -1 if flip else 1
        poly(d, [(cx - sgn * 150 * s, cy), (cx - sgn * 260 * s, cy - 90 * s), (cx - sgn * 260 * s, cy + 90 * s)], fin)
        ellipse(d, cx, cy, 190 * s, 110 * s, body)
        poly(d, [(cx - sgn * 40 * s, cy - 95 * s), (cx + sgn * 60 * s, cy - 170 * s), (cx + sgn * 90 * s, cy - 85 * s)], fin)
        d.rectangle([cx - 25 * s, cy - 100 * s, cx + 15 * s, cy + 100 * s], fill=stripe)
        ellipse(d, cx + sgn * 110 * s, cy - 25 * s, 30 * s, 30 * s, C["isik"])
        ellipse(d, cx + sgn * 118 * s, cy - 25 * s, 15 * s, 15 * s, C["siyah"])
    fish(700, 900, 1.3, C["turuncu1"], C["turuncu2"], C["isik"])
    fish(1700, 1250, 1.0, C["sari"], C["mavi"], C["lacivert"], flip=True)
    fish(500, 1700, 0.9, C["turkuaz"], C["petrol"], C["limon"])
    fish(1900, 1900, 1.2, C["kirmizi"], C["bordo"], C["ten"], flip=True)
    fish(1250, 600, 0.8, C["mor1"], C["mor2"], C["lila"])
    fish(1100, 2050, 0.85, C["mavi"], C["lacivert"], C["sari"])
    # kaplumbağa
    cx, cy = 1300, 1500
    for dx, dy in [(-230, -120), (230, -120), (-200, 140), (200, 140)]:
        ellipse(d, cx + dx, cy + dy, 110, 55, C["yosun1"])
    ellipse(d, cx + 330, cy, 90, 75, C["yosun1"])
    ellipse(d, cx + 360, cy - 20, 14, 14, C["siyah"])
    ellipse(d, cx, cy, 260, 190, C["kahve"])
    for dx, dy in [(0, 0), (-120, -60), (120, -60), (-120, 70), (120, 70)]:
        ellipse(d, cx + dx, cy + dy, 70, 55, C["koyukahve"])
    # denizanası
    for cx, cy, s in [(2050, 500, 1.0), (350, 450, 0.7)]:
        d.pieslice([cx - 160 * s, cy - 150 * s, cx + 160 * s, cy + 150 * s], 180, 360, fill=C["lila"])
        for k in range(5):
            x = cx - 120 * s + k * 60 * s
            d.line([(x, cy), (x + 20 * s, cy + 220 * s)], fill=C["mor1"], width=int(18 * s))
    # baloncuklar
    for _ in range(24):
        x = rnd.randint(100, 2300); y = rnd.randint(150, 2300)
        r = rnd.randint(18, 40)
        ellipse(d, x, y, r, r, C["gri"])
    # batık sandık
    d.rectangle([2200 - 230, 2200, 2200 + 30, 2380], fill=C["koyukahve"])
    d.rectangle([2200 - 230, 2120, 2200 + 30, 2200], fill=C["kahve"])
    d.rectangle([2200 - 120, 2170, 2200 - 80, 2240], fill=C["sari"])
    # derin gölge şeridi / gece tonu alt köşe
    poly(d, [(0, H), (0, 3300), (500, 3394)], C["gece"])
    poly(d, [(W, H), (W, 3250), (W - 600, 3394)], C["siyah"])
    return im, P


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, fn in [("kolay-deniz-feneri", deniz_feneri), ("orta-dag-evi", dag_evi), ("zor-mercan-resifi", mercan_resifi)]:
        im, pal = fn()
        im.save(OUT / f"{name}.png", optimize=True)
        print(name, len(set(pal.values())), "renk")


if __name__ == "__main__":
    main()
