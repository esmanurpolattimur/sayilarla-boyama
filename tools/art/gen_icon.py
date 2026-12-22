"""Uygulama ikonu: projeye özgü, basit geometrik çizim."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parents[2] / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
S = 1024
im = Image.new("RGB", (S, S), "#2B2B2D")
d = ImageDraw.Draw(im)
d.rounded_rectangle([212, 150, 812, 874], radius=30, fill="white")
cols = ["#3A86C8", "#F25C9A", "#FFD23F", "#6DBE45"]
cells = [(262, 200, 512, 520), (512, 200, 762, 520), (262, 520, 512, 824), (512, 520, 762, 824)]
for (x0, y0, x1, y1), c in zip(cells, cols[:2] + [None, cols[3]]):
    if c:
        d.rectangle([x0, y0, x1, y1], fill=c)
for x0, y0, x1, y1 in cells:
    d.rectangle([x0, y0, x1, y1], outline="#2A2A2A", width=10)
try:
    f = ImageFont.truetype("arialbd.ttf", 170)
except OSError:
    f = ImageFont.load_default()
d.text((387, 672), "3", fill="#2A2A2A", font=f, anchor="mm")
for size in (192, 512):
    im.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png", optimize=True)
print("ok")
