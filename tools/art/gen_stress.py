"""Stres testi görseli: ~2200 hücreli düz renkli mozaik (Voronoi). Galeriye eklenmez."""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

W, H = 2400, 3394
rng = np.random.default_rng(1)
pts = rng.uniform([0, 0], [W, H], size=(2200, 2))
cols = rng.integers(0, 30, size=len(pts))
pal = (rng.uniform(30, 230, size=(30, 3))).astype(np.uint8)
yy, xx = np.mgrid[0:H, 0:W]
_, idx = cKDTree(pts).query(np.stack([xx.ravel(), yy.ravel()], 1), workers=-1)
img = pal[cols[idx]].reshape(H, W, 3)
out = Path(__file__).parent / "out" / "stres-mozaik.png"
Image.fromarray(img).save(out)
print(out)
