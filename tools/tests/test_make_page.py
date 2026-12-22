"""Bölüm 4 kabul kriterleri için otomatik testler.

Çalıştırma: python -m pytest tools/tests -q
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import make_page as mp  # noqa: E402

PAGES = TOOLS.parent / "public" / "pages"
MIN_AREA = 180


def synthetic(seed: int = 3, w: int = 300, h: int = 424) -> np.ndarray:
    """Düz renkli şekiller + birkaç piksellik gürültü lekeleri."""
    rnd = np.random.default_rng(seed)
    im = Image.new("RGB", (w, h), (240, 240, 245))
    d = ImageDraw.Draw(im)
    cols = [(220, 40, 50), (40, 120, 200), (250, 200, 40), (60, 170, 80), (120, 60, 160), (30, 30, 35)]
    for i in range(14):
        x, y = rnd.integers(0, w - 40), rnd.integers(0, h - 40)
        s = int(rnd.integers(20, 90))
        c = cols[i % len(cols)]
        if i % 2:
            d.ellipse([x, y, x + s, y + s * 0.7], fill=c)
        else:
            d.rectangle([x, y, x + s * 0.6, y + s], fill=c)
    arr = np.asarray(im).copy()
    # küçük lekeler: birleşip yok olmalı
    for _ in range(40):
        x, y = rnd.integers(0, w - 3), rnd.integers(0, h - 3)
        arr[y : y + 2, x : x + 2] = cols[int(rnd.integers(0, len(cols)))]
    # ince çizgi (yarıçap < 4): birleşmeli
    arr[200:203, 10:290] = (30, 30, 35)
    return arr


def silent(*_a, **_k):
    pass


@pytest.fixture(scope="module")
def synth_result():
    return mp.build_page(synthetic(), "test", "Test", 6, MIN_AREA, log=silent)


def check_package(page: dict, labels: np.ndarray, min_area: int) -> None:
    h, w = labels.shape
    assert page["width"] == w and page["height"] == h
    n = len(page["regions"])
    assert labels.max() == n - 1
    area = np.bincount(labels.ravel(), minlength=n)
    dist = mp.distance_to_boundary(labels.astype(np.int32))
    for r in page["regions"]:
        rid = r["id"]
        assert r["area"] == area[rid]
        assert r["area"] >= min_area, f"bölge {rid} min-area altında"
        L = r["label"]
        assert labels[L["y"], L["x"]] == rid, f"bölge {rid} sembolü dışarıda"
        assert 5 <= L["size"] <= 64
        assert 1 <= len(r["samples"]) <= 64
        for x, y in r["samples"]:
            assert labels[y, x] == rid, f"bölge {rid} kontrol noktası dışarıda"
        if len(r["samples"]) > 1 or r["samples"][0] != [L["x"], L["y"]]:
            for x, y in r["samples"]:
                assert dist[y, x] >= mp.SAMPLE_CLEARANCE
        x0, y0, x1, y1 = r["bbox"]
        ys, xs = np.nonzero(labels[y0 : y1 + 1, x0 : x1 + 1] == rid)
        assert len(ys) == r["area"]
        assert xs.min() == 0 and ys.min() == 0 and xs.max() == x1 - x0 and ys.max() == y1 - y0
        assert 0 <= r["color"] < len(page["palette"])
    # komşu bölgeler farklı renkte (aynı renkliler birleşmiş olmalı)
    a, b, _ = mp.shared_boundaries(labels.astype(np.int32), n)
    colors = np.array([r["color"] for r in page["regions"]])
    assert np.all(colors[a] != colors[b])
    syms = [p["symbol"] for p in page["palette"]]
    assert syms == mp.SYMBOLS[: len(syms)]


def test_symbols():
    assert len(mp.SYMBOLS) == 37
    for bad in ("g", "i", "q", "0"):
        assert bad not in mp.SYMBOLS


def test_synthetic_package_valid(synth_result):
    check_package(synth_result.page, synth_result.labels, MIN_AREA)


def test_synthetic_has_no_thin_regions(synth_result):
    labels = synth_result.labels.astype(np.int32)
    n = int(labels.max()) + 1
    radius, _ = mp.region_max(labels, mp.distance_to_boundary(labels), n)
    assert radius.min() >= mp.MIN_RADIUS


def test_deterministic_in_memory():
    a = mp.build_page(synthetic(5), "t", "T", 6, MIN_AREA, log=silent)
    b = mp.build_page(synthetic(5), "t", "T", 6, MIN_AREA, log=silent)
    assert json.dumps(a.page) == json.dumps(b.page)
    assert np.array_equal(a.labels, b.labels)


def test_regions_roundtrip(synth_result):
    data = mp.encode_regions(synth_result.labels)
    back = mp.decode_regions(data, synth_result.page["width"], synth_result.page["height"])
    assert np.array_equal(back, synth_result.labels)
    # gzip başlığı sabit (mtime=0): bayt bayt aynı
    assert data == mp.encode_regions(synth_result.labels)


def test_close_colors_merge():
    from skimage.color import rgb2lab

    cmap = np.array([[0, 1, 2]], dtype=np.int32)
    rgb = np.array([[200, 50, 50], [201, 51, 50], [20, 20, 200]], dtype=np.float64) / 255
    lab = rgb2lab(rgb[None])[0].astype(np.float32)
    out, centers = mp.merge_close_colors(cmap, lab)
    assert len(centers) == 2
    assert out[0, 0] == out[0, 1] != out[0, 2]


def test_cli_deterministic(tmp_path):
    """Tam boyut: aynı girdi + parametreler -> aynı page.json ve regions.bin."""
    src = TOOLS / "art" / "out" / "kolay-deniz-feneri.png"
    if not src.exists():
        pytest.skip("örnek görsel yok: python tools/art/gen_samples.py")
    outs = []
    for k in range(2):
        out = tmp_path / f"run{k}"
        mp.main([str(src), "--id", "x", "--title", "X", "--colors", "12", "--min-area", "180", "--out", str(out)])
        outs.append(out / "x")
    assert (outs[0] / "page.json").read_bytes() == (outs[1] / "page.json").read_bytes()
    assert (outs[0] / "regions.bin").read_bytes() == (outs[1] / "regions.bin").read_bytes()


@pytest.mark.parametrize("page_id,colors", [("deniz-feneri", 12), ("dag-evi", 24), ("mercan-resifi", 37)])
def test_sample_pages(page_id, colors):
    d = PAGES / page_id
    if not d.exists():
        pytest.skip(f"{page_id} üretilmemiş")
    page = json.loads((d / "page.json").read_text(encoding="utf-8"))
    labels = mp.decode_regions((d / "regions.bin").read_bytes(), page["width"], page["height"])
    assert (page["width"], page["height"]) == (mp.PAGE_W, mp.PAGE_H)
    assert len(page["palette"]) == colors
    check_package(page, labels, MIN_AREA)
    lines = Image.open(d / "lines.png")
    assert lines.mode == "RGBA" and lines.size == (mp.PAGE_W, mp.PAGE_H)
    assert (d / "thumb.png").exists()
