"""Zor (37 renk, çok bölgeli) özgün sayfalar. Tamamen bu projede kodla çizilmiştir.

Çıktılar tools/art/out/ altına:
  zor-tatli-diyari.png, zor-cadi-kazani.png, zor-ejderha-kalesi.png,
  zor-okuma-kosesi.png, zor-cicek-bahcesi.png
"""
from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

W, H = 2400, 3394
OUT = Path(__file__).parent / "out"

# Ortak 37 renklik palet (birbirinden yeterince ayrık olduğu mercan sayfasında doğrulandı)
HEX = {
    "beyaz": "#F2FBFF", "buz": "#D7F0F7", "gok": "#A9DCEB", "acikmavi": "#6BBAD6", "mavi": "#2F7FB0",
    "parlakmavi": "#2E9BE6", "koyumavi": "#1C4E80", "lacivert": "#1E2A5A", "gece": "#2B2F4F",
    "mor": "#5B3A8E", "eflatun": "#9D6FD8", "lila": "#C9B6E8", "pembe": "#F05FA0", "toz": "#FFA9C6",
    "murdum": "#B0284C", "gul": "#E2405A", "kirmizi": "#C8202E", "bordo": "#701A2A", "mercan": "#FF7F6E",
    "turuncu": "#FF9A2E", "koyuturuncu": "#E86A17", "sari": "#FFD93B", "limon": "#F6F08A",
    "kum": "#F1D9A7", "toprak": "#D9B77A", "kahve": "#6A4024", "koyukahve": "#3B2416", "ten": "#F0C2A0",
    "yesil1": "#9BD36A", "yesil2": "#4CA64C", "yesil3": "#2A6E3F", "turkuaz": "#3CCFC0", "petrol": "#1F7A7A",
    "gri": "#C4C6CC", "tas": "#8C8A93", "antrasit": "#5C5966", "siyah": "#1B1B22",
}


def rgb(name: str) -> tuple[int, int, int]:
    h = HEX[name].lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


C = {k: rgb(k) for k in HEX}


class Canvas:
    def __init__(self, bg: str):
        self.im = Image.new("RGB", (W, H), C[bg])
        self.d = ImageDraw.Draw(self.im)

    # temel şekiller
    def rect(self, x0, y0, x1, y1, col):
        self.d.rectangle([x0, y0, x1, y1], fill=C[col])

    def ell(self, cx, cy, rx, ry, col):
        self.d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=C[col])

    def poly(self, pts, col):
        self.d.polygon([(float(x), float(y)) for x, y in pts], fill=C[col])

    def line(self, pts, col, w):
        self.d.line([(float(x), float(y)) for x, y in pts], fill=C[col], width=int(w), joint="curve")

    def pie(self, cx, cy, r, a0, a1, col):
        self.d.pieslice([cx - r, cy - r, cx + r, cy + r], a0, a1, fill=C[col])

    def masked(self, draw_mask, draw_pattern):
        """Desen yalnızca maske içine boyanır."""
        mask = Image.new("L", (W, H), 0)
        draw_mask(ImageDraw.Draw(mask))
        layer = self.im.copy()
        draw_pattern(ImageDraw.Draw(layer))
        self.im.paste(layer, mask=mask)

    # bileşik şekiller
    def star(self, cx, cy, r, col, n=5, inner=0.45, rot=-math.pi / 2):
        pts = []
        for i in range(2 * n):
            a = rot + i * math.pi / n
            rr = r if i % 2 == 0 else r * inner
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        self.poly(pts, col)

    def flower(self, cx, cy, r, petals, cols, center, rot=0.0, layers=2):
        for k in range(layers):
            rr = r * (1 - k * 0.32)
            col = cols[k % len(cols)]
            for i in range(petals):
                a = rot + (i + 0.5 * k) * 2 * math.pi / petals
                px, py = cx + rr * 0.55 * math.cos(a), cy + rr * 0.55 * math.sin(a)
                self.petal(px, py, rr * 0.5, rr * 0.24, a, col)
        self.ell(cx, cy, r * 0.22, r * 0.22, center)

    def petal(self, cx, cy, l, w, a, col):
        pts = []
        for t in range(0, 361, 20):
            u = math.radians(t)
            x, y = l * math.cos(u), w * math.sin(u)
            pts.append((cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)))
        self.poly(pts, col)

    def leaf(self, x0, y0, x1, y1, w, col, vein=None):
        a = math.atan2(y1 - y0, x1 - x0)
        l = math.hypot(x1 - x0, y1 - y0) / 2
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        self.petal(cx, cy, l, w, a, col)
        if vein:
            self.line([(x0, y0), (x1, y1)], vein, max(4, w * 0.12))

    def bricks(self, x0, y0, x1, y1, bw, bh, cols, mortar, rnd):
        self.rect(x0, y0, x1, y1, mortar)
        row = 0
        y = y0
        while y < y1:
            off = (bw // 2) * (row % 2)
            x = x0 - off
            while x < x1:
                self.rect(max(x0, x + 5), y + 5, min(x1, x + bw - 5), min(y1, y + bh - 5), rnd.choice(cols))
                x += bw
            y += bh
            row += 1

    def wave(self, y0, amp, period, phase, col, bottom=H, x0=0, x1=W):
        pts = [(x0, bottom)]
        for x in range(int(x0), int(x1) + 21, 20):
            pts.append((x, y0 + amp * math.sin(x / period * 2 * math.pi + phase)))
        pts.append((x1, bottom))
        self.poly(pts, col)


# ---------------------------------------------------------------- 1. Tatlı Diyarı
def tatli_diyari():
    rnd = random.Random(21)
    c = Canvas("gok")
    c.rect(0, 0, W, 700, "acikmavi")
    # güneş: dilimli turuncu
    sx, sy, sr = 1880, 480, 260
    for i in range(16):
        a = i * math.pi / 8
        c.poly([(sx + (sr + 40) * math.cos(a - 0.12), sy + (sr + 40) * math.sin(a - 0.12)),
                (sx + (sr + 190) * math.cos(a), sy + (sr + 190) * math.sin(a)),
                (sx + (sr + 40) * math.cos(a + 0.12), sy + (sr + 40) * math.sin(a + 0.12))],
               "sari" if i % 2 else "turuncu")
    c.ell(sx, sy, sr, sr, "koyuturuncu")
    c.ell(sx, sy, sr - 30, sr - 30, "turuncu")
    for i in range(10):
        c.pie(sx, sy, sr - 55, i * 36 + 3, i * 36 + 33, "sari")
    c.ell(sx, sy, 40, 40, "limon")
    # dondurma bulutları
    for cx, cy, s, col in [(420, 420, 1.0, "toz"), (980, 300, 0.8, "kum"), (1150, 760, 0.6, "lila")]:
        for dx, dy, r in [(-200, 40, 150), (-40, -40, 190), (150, 20, 160), (40, 80, 170)]:
            c.ell(cx + dx * s, cy + dy * s, r * s, r * s * 0.85, col)
        for _ in range(9):
            a = rnd.uniform(0, 2 * math.pi); rr = rnd.uniform(40, 160) * s
            x, y = cx + rr * math.cos(a), cy + rr * 0.7 * math.sin(a)
            c.petal(x, y, 22 * s + 10, 9, rnd.uniform(0, math.pi), rnd.choice(["pembe", "parlakmavi", "sari", "yesil1"]))
        c.ell(cx - 40 * s, cy - 210 * s, 45 * s, 45 * s, "kirmizi")
    # gökkuşağı
    cols = ["kirmizi", "koyuturuncu", "sari", "yesil2", "parlakmavi", "mor"]
    gx, gy = 1350, 2100
    for i, col in enumerate(cols):
        r = 1350 - i * 70
        c.pie(gx, gy, r, 180, 360, col)
    c.pie(gx, gy, 1350 - 6 * 70, 180, 360, "gok")
    # tepeler
    c.wave(1900, 90, 1700, 0.3, "yesil1")
    c.wave(2250, 80, 1300, 2.2, "yesil2")
    c.wave(2750, 60, 1100, 4.0, "yesil3")
    # şeker kamışı çiti
    for x in range(80, W, 170):
        y0 = 2380 + 40 * math.sin(x / 300)
        c.rect(x, y0, x + 46, y0 + 320, "beyaz")
        for k in range(5):
            c.poly([(x, y0 + 30 + k * 64), (x + 46, y0 + k * 64), (x + 46, y0 + 28 + k * 64), (x, y0 + 58 + k * 64)], "kirmizi")
        c.pie(x + 60, y0, 60, 180, 360, "beyaz")
        c.pie(x + 60, y0, 32, 180, 360, "acikmavi" if False else "yesil2")
    # lolipop ağaçları
    for x, y, r in [(260, 1820, 170), (620, 2000, 130), (2150, 1900, 160), (1780, 2120, 120)]:
        c.rect(x - 18, y, x + 18, y + 420, "kum")
        cols2 = ["pembe", "beyaz", "eflatun", "toz"]
        for k in range(6):
            c.ell(x, y, r - k * r / 6, r - k * r / 6, cols2[k % 4])
    # kurabiye ev
    hx, hy = 950, 2300
    c.rect(hx, hy, hx + 600, hy + 520, "toprak")
    for gx2 in range(hx + 20, hx + 600, 90):
        for gy2 in range(hy + 30, hy + 520, 90):
            c.ell(gx2 + 25, gy2 + 25, 14, 14, "koyukahve")
    c.poly([(hx - 70, hy + 10), (hx + 300, hy - 330), (hx + 670, hy + 10)], "kahve")
    for k in range(6):
        y = hy - 300 + k * 52
        c.wave(y, 10, 60, k, "beyaz" if k % 2 == 0 else "toz", bottom=y + 22,
               x0=hx + 300 - (k + 1) * 58, x1=hx + 300 + (k + 1) * 58)
    c.rect(hx + 230, hy + 270, hx + 370, hy + 520, "kirmizi")
    c.ell(hx + 340, hy + 400, 14, 14, "sari")
    for wx in (hx + 60, hx + 430):
        c.rect(wx, hy + 120, wx + 110, hy + 230, "limon")
        c.rect(wx + 48, hy + 120, wx + 62, hy + 230, "beyaz")
        c.rect(wx, hy + 168, wx + 110, hy + 182, "beyaz")
    # pasta kule
    tx = 1800
    for k, (w, col, top) in enumerate([(520, "toz", "beyaz"), (400, "lila", "pembe"), (280, "limon", "beyaz")]):
        y = 2700 - k * 190
        c.rect(tx - w / 2, y - 190, tx + w / 2, y, col)
        for j in range(int(w // 60)):
            c.pie(tx - w / 2 + 30 + j * 60, y - 190, 30, 0, 180, top)
    c.ell(tx, 2120, 40, 40, "kirmizi")
    # şeker taneleri ve dondurma külahları ön planda
    for x in (300, 650, 2050):
        y = 3000
        c.poly([(x - 110, y - 40), (x + 110, y - 40), (x, y + 300)], "toprak")
        for k in range(4):
            c.line([(x - 100 + k * 55, y - 40), (x - 10 + k * 20, y + 260)], "koyuturuncu", 10)
        for dx, col in [(-60, "toz"), (60, "yesil1"), (0, "kum")]:
            c.ell(x + dx, y - 90 - (dx == 0) * 70, 95, 85, col)
    for _ in range(40):
        x, y = rnd.randint(80, 2300), rnd.randint(3050, 3330)
        c.petal(x, y, 26, 11, rnd.uniform(0, math.pi), rnd.choice(["pembe", "parlakmavi", "sari", "eflatun", "turkuaz", "kirmizi"]))
    return c.im


# ---------------------------------------------------------------- 2. Cadı Kazanı
def cadi_kazani():
    rnd = random.Random(5)
    c = Canvas("gece")
    c.rect(0, 0, W, 900, "lacivert")
    c.rect(0, 900, W, 1700, "gece")
    # ay
    c.ell(1950, 420, 230, 230, "limon")
    c.ell(2050, 360, 210, 210, "lacivert")
    for _ in range(30):
        x, y = rnd.randint(60, 2340), rnd.randint(60, 1500)
        c.star(x, y, rnd.randint(18, 40), rnd.choice(["sari", "limon", "beyaz"]), n=rnd.choice([4, 5]), inner=0.4)
    # yarasalar
    for x, y, s in [(500, 400, 1.0), (850, 650, 0.7), (1400, 300, 0.85)]:
        pts = [(x, y)]
        for k in range(4):
            pts += [(x + (60 + k * 50) * s, y - (40 - k * 5) * s), (x + (85 + k * 50) * s, y + 15 * s)]
        c.poly(pts + [(x, y + 40 * s)], "siyah")
        pts = [(x, y)]
        for k in range(4):
            pts += [(x - (60 + k * 50) * s, y - (40 - k * 5) * s), (x - (85 + k * 50) * s, y + 15 * s)]
        c.poly(pts + [(x, y + 40 * s)], "siyah")
        c.ell(x, y + 10 * s, 45 * s, 55 * s, "antrasit")
        c.ell(x - 15 * s, y, 8 * s + 4, 8 * s + 4, "sari")
        c.ell(x + 15 * s, y, 8 * s + 4, 8 * s + 4, "sari")
    # taş duvar
    c.bricks(0, 1700, W, 2550, 200, 100, ["tas", "antrasit", "gri"], "siyah", rnd)
    # zemin tahta
    for k, y in enumerate(range(2550, H, 120)):
        c.rect(0, y, W, y + 115, "kahve" if k % 2 == 0 else "koyukahve")
        for x in range(-k * 150 % 600, W, 600):
            c.rect(x, y, x + 10, y + 115, "siyah")
    # kazan
    kx, ky = 1200, 2450
    for lx in (-260, 0, 260):
        c.poly([(kx + lx - 50, ky + 320), (kx + lx + 50, ky + 320), (kx + lx + 25, ky + 430), (kx + lx - 25, ky + 430)], "siyah")
    c.ell(kx, ky + 80, 560, 380, "antrasit")
    c.ell(kx, ky - 200, 520, 90, "siyah")
    c.ell(kx, ky - 205, 470, 70, "yesil1")
    for side in (-1, 1):
        c.ell(kx + side * 590, ky - 60, 90, 120, "siyah")
        c.ell(kx + side * 590, ky - 60, 45, 70, "antrasit")
    for i in range(7):
        x = kx - 360 + i * 120
        c.ell(x, ky + 60, 48, 52, "beyaz")
        c.ell(x - 16, ky + 55, 12, 14, "siyah")
        c.ell(x + 16, ky + 55, 12, 14, "siyah")
        c.rect(x - 22, ky + 92, x + 22, ky + 110, "gri")
    # kabarcıklar
    for _ in range(26):
        x = kx + rnd.randint(-420, 420); y = ky - 230 - rnd.randint(0, 520)
        r = rnd.randint(28, 70)
        c.ell(x, y, r, r, rnd.choice(["yesil1", "turkuaz", "limon", "yesil2"]))
        c.ell(x - r * 0.35, y - r * 0.35, r * 0.25, r * 0.25, "beyaz")
    # hayalet
    gx, gy = 1200, 1250
    pts = []
    for t in range(181):
        a = math.pi + t * math.pi / 180
        pts.append((gx + 330 * math.cos(a), gy + 300 * math.sin(a)))
    for k in range(9):
        x = gx + 330 - k * 82.5
        pts.append((x, gy + 520 + (60 if k % 2 == 0 else 0)))
    c.poly(pts, "beyaz")
    c.ell(gx - 110, gy - 30, 70, 85, "siyah")
    c.ell(gx + 110, gy - 30, 70, 85, "siyah")
    c.ell(gx - 85, gy - 60, 24, 28, "beyaz")
    c.ell(gx + 135, gy - 60, 24, 28, "beyaz")
    c.ell(gx - 200, gy + 70, 45, 28, "toz")
    c.ell(gx + 200, gy + 70, 45, 28, "toz")
    c.pie(gx, gy + 60, 70, 0, 180, "bordo")
    # kanatlar
    for side in (-1, 1):
        base = gx + side * 300
        c.poly([(base, gy), (base + side * 380, gy - 260), (base + side * 330, gy - 80), (base + side * 420, gy + 20),
                (base + side * 300, gy + 60), (base + side * 330, gy + 170), (base, gy + 120)], "eflatun")
        c.line([(base, gy + 40), (base + side * 360, gy - 230)], "mor", 18)
    # şapka
    c.poly([(gx - 300, gy - 270), (gx + 300, gy - 270), (gx + 60, gy - 720), (gx + 210, gy - 820), (gx - 40, gy - 760), (gx - 120, gy - 270)], "mor")
    c.ell(gx, gy - 270, 380, 70, "mor")
    c.rect(gx - 170, gy - 400, gx + 150, gy - 320, "turuncu")
    c.rect(gx - 50, gy - 410, gx + 30, gy - 310, "sari")
    c.rect(gx - 25, gy - 385, gx + 5, gy - 335, "turuncu")
    # şişeler ve kabaklar
    for x, h, body, liq in [(250, 420, "gri", "pembe"), (520, 300, "gri", "turkuaz"), (1900, 380, "gri", "eflatun"), (2170, 280, "gri", "limon")]:
        y = 2950
        c.ell(x, y - h * 0.35, 130, h * 0.45, body)
        c.ell(x, y - h * 0.25, 105, h * 0.3, liq)
        c.rect(x - 40, y - h * 0.95, x + 40, y - h * 0.7, body)
        c.rect(x - 48, y - h * 1.08, x + 48, y - h * 0.93, "toprak")
        c.star(x, y - h * 0.25, 42, "beyaz", n=5)
    for x, r in [(800, 170), (1600, 200), (2250, 120)]:
        y = 3200
        for dx in (-0.55, 0.55, 0):
            c.ell(x + dx * r, y, r * 0.65, r * 0.8, "koyuturuncu" if dx else "turuncu")
        c.rect(x - 18, y - r * 0.95, x + 18, y - r * 0.7, "yesil3")
        c.poly([(x - r * 0.4, y - r * 0.2), (x - r * 0.15, y - r * 0.2), (x - r * 0.27, y - r * 0.45)], "siyah")
        c.poly([(x + r * 0.4, y - r * 0.2), (x + r * 0.15, y - r * 0.2), (x + r * 0.27, y - r * 0.45)], "siyah")
        c.pie(x, y + r * 0.05, r * 0.45, 0, 180, "siyah")
    return c.im


# ---------------------------------------------------------------- 3. Ejderha Kalesi
def ejderha_kalesi():
    rnd = random.Random(9)
    c = Canvas("buz")
    c.rect(0, 0, W, 600, "gok")
    for cx, cy, s in [(300, 300, 1), (1500, 420, 0.8), (2100, 1150, 0.7), (250, 1400, 0.6)]:
        for dx, dy, r in [(-150, 20, 110), (0, -30, 150), (150, 10, 120)]:
            c.ell(cx + dx * s, cy + dy * s, r * s, r * s * 0.8, "beyaz")
    # uzak dağlar
    c.poly([(0, 1700), (400, 900), (800, 1500), (1300, 800), (1800, 1400), (2400, 900), (2400, 1900), (0, 1900)], "lila")
    for px, py in [(400, 900), (1300, 800), (2400, 900)]:
        c.poly([(px, py), (px - 110, py + 170), (px - 40, py + 140), (px, py + 200), (px + 50, py + 140), (px + 110, py + 170)], "beyaz")
    c.wave(1850, 70, 1500, 1.0, "yesil1")
    # kayalık
    cliff = [(450, 3394), (500, 2400), (650, 2000), (900, 1900), (1550, 1900), (1800, 2050), (1950, 2500), (2000, 3394)]
    c.poly(cliff, "tas")
    for k in range(9):
        x0 = 520 + k * 165
        c.poly([(x0, 2100 + rnd.randint(0, 200)), (x0 + 120, 2150 + rnd.randint(0, 200)), (x0 + 90, 3394), (x0 - 10, 3394)],
               "antrasit" if k % 2 else "gri")
    # kale
    def tower(x, top, w, roof):
        c.bricks(x - w / 2, top, x + w / 2, 1950, 80, 50, ["gri", "beyaz", "tas"], "antrasit", rnd)
        for k in range(int(w // 60) + 1):
            if k % 2 == 0:
                c.rect(x - w / 2 + k * 60, top - 55, x - w / 2 + k * 60 + 55, top, "gri")
        c.poly([(x - w / 2 - 30, top - 55), (x + w / 2 + 30, top - 55), (x, top - 55 - w * 1.2)], roof)
        c.line([(x, top - 55 - w * 1.2), (x, top - 55 - w * 1.2 - 140)], "koyukahve", 10)
        c.poly([(x + 5, top - w * 1.2 - 195), (x + 150, top - w * 1.2 - 160), (x + 5, top - w * 1.2 - 120)], "kirmizi")
        c.ell(x, top + 160, 45, 70, "koyumavi")
        c.rect(x - 45, top + 160, x + 45, top + 240, "koyumavi")
    c.bricks(800, 1500, 1650, 1950, 90, 55, ["gri", "beyaz", "tas"], "antrasit", rnd)
    for k in range(15):
        if k % 2 == 0:
            c.rect(800 + k * 58, 1440, 855 + k * 58, 1500, "gri")
    tower(760, 1150, 260, "mor")
    tower(1690, 1050, 280, "mor")
    tower(1220, 800, 320, "eflatun")
    c.pie(1225, 1950, 150, 180, 360, "koyukahve")
    for k in range(5):
        c.rect(1095 + k * 55, 1820, 1105 + k * 55, 1950, "siyah")
    # ejderha
    body = []
    for i in range(60):
        t = i / 59
        x = 1950 - 1400 * t + 200 * math.sin(t * 5)
        y = 2600 + 450 * math.sin(t * 3.4) - 300 * t
        body.append((x, y))
    for i in range(len(body) - 1):
        w = 260 * (1 - i / 70)
        c.line([body[i], body[i + 1]], "yesil2", w)
    # pullar
    for i in range(2, 55, 2):
        x, y = body[i]
        w = 260 * (1 - i / 70)
        c.ell(x, y, w * 0.3, w * 0.22, "yesil1")
    for i in range(1, 56, 3):
        x, y = body[i]; x2, y2 = body[i + 1]
        a = math.atan2(y2 - y, x2 - x) - math.pi / 2
        w = 260 * (1 - i / 70)
        c.poly([(x + math.cos(a) * w * 0.4 - 30, y + math.sin(a) * w * 0.4),
                (x + math.cos(a) * w * 0.85, y + math.sin(a) * w * 0.85),
                (x + math.cos(a) * w * 0.4 + 30, y + math.sin(a) * w * 0.4)], "turkuaz")
    # kanat
    wx, wy = body[25]
    c.poly([(wx, wy), (wx - 300, wy - 900), (wx - 120, wy - 700), (wx + 80, wy - 1000), (wx + 160, wy - 680),
            (wx + 420, wy - 820), (wx + 300, wy - 120)], "petrol")
    for tx in (-300, 80, 420):
        c.line([(wx + 40, wy - 60), (wx + tx, wy - 880 + (tx == 420) * 60)], "yesil3", 22)
    hx, hy = body[0]
    hx, hy = hx - 60, hy - 120  # baş sola (kaleye) bakar
    c.ell(hx - 60, hy - 60, 220, 150, "yesil2")
    c.poly([(hx - 200, hy - 110), (hx - 420, hy - 40), (hx - 200, hy + 20)], "yesil2")
    c.ell(hx - 110, hy - 110, 45, 45, "sari")
    c.ell(hx - 120, hy - 110, 18, 30, "siyah")
    for k in range(3):
        c.poly([(hx + 60 - k * 80, hy - 190), (hx + 20 - k * 80, hy - 330 + k * 20), (hx - 20 - k * 80, hy - 190)], "toprak")
    # ateş (sola, yukarı doğru)
    fx, fy = hx - 420, hy - 40
    for k, col in enumerate(["kirmizi", "koyuturuncu", "turuncu", "sari"]):
        s = 1 - k * 0.22
        c.poly([(fx, fy), (fx - 420 * s, fy - 220 * s), (fx - 330 * s, fy - 60 * s), (fx - 480 * s, fy + 40 * s),
                (fx - 320 * s, fy + 80 * s), (fx - 380 * s, fy + 230 * s)], col)
    # köy evleri ve ağaçlar
    for x, y, col, roof in [(150, 2900, "kum", "kirmizi"), (2150, 2850, "ten", "koyuturuncu"), (380, 3200, "toprak", "bordo"), (2050, 3220, "kum", "kahve")]:
        c.rect(x - 130, y, x + 130, y + 220, col)
        c.poly([(x - 170, y + 10), (x, y - 160), (x + 170, y + 10)], roof)
        c.rect(x - 35, y + 100, x + 35, y + 220, "koyukahve")
        c.rect(x + 60, y + 60, x + 110, y + 110, "limon")
    for x, y in [(120, 2500), (330, 2650), (2250, 2550), (2120, 2700)]:
        c.rect(x - 18, y, x + 18, y + 200, "kahve")
        c.ell(x, y - 30, 110, 140, "yesil3")
        c.ell(x - 30, y - 60, 50, 60, "yesil2")
    return c.im


# ---------------------------------------------------------------- 4. Okuma Köşesi
def okuma_kosesi():
    rnd = random.Random(13)
    c = Canvas("kum")
    # çizgili duvar kâğıdı
    for k, x in enumerate(range(0, W, 120)):
        c.rect(x, 0, x + 60, 2300, "ten")
        for y in range(80, 2300, 240):
            c.flower(x + 90, y + (k % 2) * 120, 34, 5, ["toz"], "sari", layers=1)
    # pencere
    c.rect(1400, 250, 2200, 1250, "beyaz")
    c.rect(1440, 290, 2160, 1210, "gok")
    c.ell(1950, 500, 90, 90, "limon")
    c.wave(1050, 40, 400, 0, "yesil1", bottom=1210, x0=1440, x1=2160)
    c.rect(1785, 290, 1815, 1210, "beyaz")
    c.rect(1440, 735, 2160, 765, "beyaz")
    for side, x in ((1, 1330), (-1, 2270)):
        pts = [(x, 200)]
        for y in range(200, 1450, 50):
            pts.append((x + side * (110 + 25 * math.sin(y / 60)), y))
        pts.append((x, 1450))
        c.poly(pts, "murdum")
    c.rect(1300, 180, 2300, 230, "kahve")
    # kitaplık
    sx0, sx1 = 150, 1200
    c.rect(sx0, 300, sx1, 2350, "kahve")
    c.rect(sx0 + 40, 340, sx1 - 40, 2310, "koyukahve")
    book_cols = ["kirmizi", "mavi", "yesil2", "sari", "mor", "turuncu", "petrol", "pembe", "acikmavi", "bordo", "turkuaz", "eflatun", "koyumavi", "mercan", "yesil3"]
    for shelf in range(5):
        y1 = 700 + shelf * 400
        c.rect(sx0 + 40, y1, sx1 - 40, y1 + 40, "kahve")
        x = sx0 + 60
        while x < sx1 - 120:
            if rnd.random() < 0.12:
                # yatık kitap yığını
                for k in range(3):
                    c.rect(x, y1 - 50 - k * 50, x + 200, y1 - 6 - k * 50, rnd.choice(book_cols))
                x += 220
                continue
            bw = rnd.randint(45, 85); bh = rnd.randint(230, 330)
            col = rnd.choice(book_cols)
            c.rect(x, y1 - bh, x + bw, y1, col)
            c.rect(x + 8, y1 - bh + 40, x + bw - 8, y1 - bh + 70, "kum" if col != "sari" else "kahve")
            x += bw + 8
    # saksılar rafın üstünde
    for x in (300, 800):
        c.poly([(x - 80, 120), (x + 80, 120), (x + 60, 300), (x - 60, 300)], "koyuturuncu")
        for k in range(6):
            a = -math.pi / 2 + (k - 2.5) * 0.4
            c.leaf(x, 120, x + 230 * math.cos(a), 120 + 230 * math.sin(a), 38, "yesil2", "yesil3")
    # halı
    c.ell(1300, 2950, 1150, 380, "gul")
    for k, col in enumerate(["sari", "murdum", "toz", "turuncu", "gul"]):
        c.ell(1300, 2950, 1050 - k * 190, 340 - k * 62, col)
    for k in range(24):
        a = k * 2 * math.pi / 24
        c.ell(1300 + 980 * math.cos(a), 2950 + 315 * math.sin(a), 22, 22, "beyaz")
    # zemin tahta (halının arkasında görünen)
    # koltuk
    ax, ay = 1700, 2200
    c.rect(ax - 420, ay - 520, ax + 420, ay + 120, "acikmavi")
    c.rect(ax - 520, ay - 250, ax - 360, ay + 250, "mavi")
    c.rect(ax + 360, ay - 250, ax + 520, ay + 250, "mavi")
    c.rect(ax - 380, ay, ax + 380, ay + 250, "mavi")
    for k in range(4):
        c.ell(ax - 280 + k * 190, ay - 300, 26, 26, "koyumavi")
    c.rect(ax - 470, ay + 250, ax - 410, ay + 380, "koyukahve")
    c.rect(ax + 410, ay + 250, ax + 470, ay + 380, "koyukahve")
    # okuyan kişi (basit, yüzü olmayan figür)
    px, py = ax, ay - 140
    c.ell(px, py - 280, 115, 125, "ten")
    c.pie(px, py - 300, 135, 180, 360, "kahve")
    c.ell(px, py - 430, 70, 60, "kahve")
    c.rect(px - 170, py - 160, px + 170, py + 150, "sari")
    for k in range(4):
        c.rect(px - 170, py - 120 + k * 70, px + 170, py - 90 + k * 70, "turuncu")
    c.rect(px - 250, py + 130, px + 250, py + 230, "mor")
    c.poly([(px - 200, py - 20), (px, py + 40), (px + 200, py - 20), (px + 200, py + 100), (px, py + 150), (px - 200, py + 100)], "beyaz")
    c.rect(px - 5, py + 30, px + 5, py + 150, "gri")
    # kedi
    cx, cy = 600, 2900
    c.ell(cx, cy, 230, 130, "antrasit")
    c.ell(cx + 200, cy - 80, 100, 90, "antrasit")
    c.poly([(cx + 130, cy - 150), (cx + 160, cy - 240), (cx + 200, cy - 160)], "antrasit")
    c.poly([(cx + 220, cy - 160), (cx + 270, cy - 240), (cx + 290, cy - 140)], "antrasit")
    c.line([(cx - 220, cy + 40), (cx - 380, cy - 60), (cx - 330, cy - 180)], "antrasit", 50)
    for k in range(3):
        c.rect(cx - 120 + k * 90, cy - 110, cx - 80 + k * 90, cy + 100, "tas")
    # lamba
    lx = 2250
    c.rect(lx - 12, 1500, lx + 12, 2600, "siyah")
    c.ell(lx, 2620, 120, 40, "siyah")
    c.poly([(lx - 170, 1500), (lx + 170, 1500), (lx + 110, 1250), (lx - 110, 1250)], "sari")
    for k in range(4):
        c.rect(lx - 150 + k * 80, 1460, lx - 110 + k * 80, 1500, "turuncu")
    # yerdeki kitaplar ve fincan
    for k, col in enumerate(["parlakmavi", "yesil1", "kirmizi"]):
        c.rect(1950, 3150 - k * 60, 2300, 3205 - k * 60, col)
    c.rect(950, 3150, 1080, 3290, "beyaz")
    c.ell(1015, 3150, 65, 20, "kahve")
    c.ell(1100, 3220, 40, 50, "beyaz")
    c.ell(1100, 3220, 18, 26, "kum")
    return c.im


# ---------------------------------------------------------------- 5. Çiçek Bahçesi
def cicek_bahcesi():
    rnd = random.Random(17)
    c = Canvas("yesil3")
    # arka plan yaprakları
    for _ in range(140):
        x, y = rnd.randint(0, W), rnd.randint(0, H)
        a = rnd.uniform(0, 2 * math.pi); l = rnd.randint(140, 260)
        c.leaf(x, y, x + l * math.cos(a), y + l * math.sin(a), rnd.randint(40, 70), rnd.choice(["yesil1", "yesil2", "petrol"]), "yesil3")
    # eğrelti benzeri sap ve yapraklar
    for x0 in (200, 2200):
        for i in range(14):
            y = 3300 - i * 160
            x = x0 + 60 * math.sin(i / 2)
            c.leaf(x, y, x + 260, y - 90, 50, "yesil1", "yesil2")
            c.leaf(x, y, x - 260, y - 90, 50, "yesil1", "yesil2")
        c.line([(x0, 3394), (x0 + 60 * math.sin(14 / 2), 3394 - 14 * 160)], "yesil2", 26)
    flowers = [
        (1200, 1650, 520, 12, ["gul", "pembe", "toz"], "sari"),
        (500, 700, 360, 10, ["eflatun", "lila", "beyaz"], "turuncu"),
        (1900, 650, 330, 8, ["turuncu", "sari", "limon"], "koyukahve"),
        (450, 2550, 380, 14, ["parlakmavi", "acikmavi", "buz"], "sari"),
        (1950, 2600, 400, 9, ["kirmizi", "mercan", "toz"], "limon"),
        (1200, 3100, 260, 11, ["mor", "eflatun", "lila"], "sari"),
        (1250, 400, 230, 7, ["murdum", "gul", "toz"], "limon"),
        (150, 1600, 220, 9, ["sari", "limon", "beyaz"], "koyuturuncu"),
        (2250, 1650, 240, 10, ["turkuaz", "buz", "beyaz"], "mor"),
    ]
    for cx, cy, r, n, cols, center in flowers:
        c.ell(cx, cy, r * 1.05, r * 1.05, "yesil2")
        c.flower(cx, cy, r, n, cols, center, rot=rnd.uniform(0, 1), layers=3)
        # merkezde nokta halkası
        for k in range(12):
            a = k * math.pi / 6
            c.ell(cx + r * 0.15 * math.cos(a), cy + r * 0.15 * math.sin(a), r * 0.035 + 6, r * 0.035 + 6, "koyuturuncu")
    # küçük çiçekler ve böğürtlen benzeri noktalar
    for _ in range(45):
        x, y = rnd.randint(80, 2320), rnd.randint(80, 3320)
        r = rnd.randint(55, 95)
        cols = rnd.choice([["beyaz"], ["sari"], ["toz"], ["lila"], ["acikmavi"], ["mercan"]])
        c.flower(x, y, r, rnd.choice([5, 6, 8]), cols, rnd.choice(["turuncu", "sari", "kahve"]), rot=rnd.uniform(0, 3), layers=1)
    # kelebekler
    for x, y, s, a, b in [(900, 1050, 1, "turuncu", "siyah"), (1700, 1250, 0.8, "parlakmavi", "koyumavi"), (800, 2250, 0.9, "sari", "kahve")]:
        for side in (-1, 1):
            c.ell(x + side * 90 * s, y - 50 * s, 95 * s, 75 * s, a)
            c.ell(x + side * 70 * s, y + 70 * s, 65 * s, 55 * s, a)
            c.ell(x + side * 100 * s, y - 50 * s, 32 * s, 26 * s, b)
            c.ell(x + side * 70 * s, y + 70 * s, 22 * s, 20 * s, b)
        c.ell(x, y, 22 * s, 110 * s, "siyah")
        c.line([(x, y - 100 * s), (x - 60 * s, y - 200 * s)], "siyah", 8)
        c.line([(x, y - 100 * s), (x + 60 * s, y - 200 * s)], "siyah", 8)
    # uğur böcekleri
    for x, y in [(1550, 2000), (700, 1500), (1850, 3000)]:
        c.ell(x, y, 60, 50, "kirmizi")
        c.ell(x + 55, y, 28, 28, "siyah")
        c.rect(x - 4, y - 50, x + 4, y + 50, "siyah")
        for dx, dy in [(-30, -20), (-25, 22), (25, -22), (30, 18)]:
            c.ell(x + dx, y + dy, 12, 12, "siyah")
    return c.im


SCENES = [
    ("zor-tatli-diyari", tatli_diyari),
    ("zor-cadi-kazani", cadi_kazani),
    ("zor-ejderha-kalesi", ejderha_kalesi),
    ("zor-okuma-kosesi", okuma_kosesi),
    ("zor-cicek-bahcesi", cicek_bahcesi),
]


def used_colors(im: Image.Image) -> set[str]:
    import numpy as np

    a = np.asarray(im).astype(np.int32)
    packed = np.unique((a[..., 0] << 16) | (a[..., 1] << 8) | a[..., 2])
    inv = {(r << 16) | (g << 8) | b: k for k, (r, g, b) in C.items()}
    return {inv[int(v)] for v in packed if int(v) in inv}


def mosaic_frame(im: Image.Image, seed: int, band: int = 96) -> Image.Image:
    """Sayfanın kenarına renkli karolardan çerçeve: önce sahnede eksik kalan renkler,
    böylece her sayfa paletin 37 rengini de kullanır."""
    missing = [k for k in HEX if k not in used_colors(im)]
    rnd = random.Random(seed)
    others = list(HEX)
    rnd.shuffle(others)
    seq = missing * 3 + others
    d = ImageDraw.Draw(im)
    tiles = []
    step = 132
    for x in range(0, W, step):
        tiles += [(x, 0, x + step - 12, band), (x, H - band, x + step - 12, H)]
    for y in range(band + 12, H - band - 12, step):
        tiles += [(0, y, band, y + step - 12), (W - band, y, W, y + step - 12)]
    d.rectangle([0, 0, W, band + 12], fill=C["siyah"])
    d.rectangle([0, H - band - 12, W, H], fill=C["siyah"])
    d.rectangle([0, 0, band + 12, H], fill=C["siyah"])
    d.rectangle([W - band - 12, 0, W, H], fill=C["siyah"])
    order = list(range(len(tiles)))
    rnd.shuffle(order)
    for i, t in enumerate(order):
        x0, y0, x1, y1 = tiles[t]
        d.rectangle([x0 + 6, y0 + 6, min(W, x1) - 6, min(H, y1) - 6], fill=C[seq[i % len(seq)]])
    return im


def main(only: str | None = None) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, fn in SCENES:
        if only and only not in name:
            continue
        im = mosaic_frame(fn(), seed=len(name))
        im.save(OUT / f"{name}.png", optimize=True)
        print(name, len(used_colors(im)), "renk")


if __name__ == "__main__":
    import sys

    main(sys.argv[1] if len(sys.argv) > 1 else None)
