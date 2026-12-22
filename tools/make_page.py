"""Görsel -> sayılarla boyama sayfa paketi.

Kullanım:
  python tools/make_page.py girdi.png --id sonbahar-sokagi --title "Sonbahar Sokağı" --colors 37 --min-area 180

Çıktı: public/pages/<id>/{page.json, regions.bin, lines.png, thumb.png}
ve public/pages/index.json güncellenir.
"""
from __future__ import annotations

import argparse
import gzip
import io
import json
import sys
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageCms
from skimage.color import deltaE_ciede2000, lab2lch, rgb2lab
from sklearn.cluster import KMeans

PAGE_W, PAGE_H = 2400, 3394
SYMBOLS = list("123456789abcdefhjkl") + list("mnoprstuvwxyz") + ["β", "δ", "θ", "λ", "φ"]
assert len(SYMBOLS) == 37
MIN_RADIUS = 4.0
SAMPLE_CLEARANCE = 2  # sınırdan en az bu kadar px uzak
MAX_SAMPLES = 64
LINE_RGB = (0x2A, 0x2A, 0x2A)
MAX_REGIONS = 65535
REPO = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------- 1. yükleme
def load_image(path: Path, width: int = PAGE_W, height: int = PAGE_H) -> np.ndarray:
    im = Image.open(path)
    icc = im.info.get("icc_profile")
    if icc:
        try:
            src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            dst = ImageCms.createProfile("sRGB")
            mode = "RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB"
            im = ImageCms.profileToProfile(im.convert(mode), src, dst, outputMode=mode)
        except Exception as exc:  # profil bozuksa sRGB varsay
            print(f"uyarı: ICC profili uygulanamadı ({exc}), sRGB varsayıldı", file=sys.stderr)
    im = im.convert("RGBA")
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
    im = Image.alpha_composite(bg, im).convert("RGB")
    # merkezden kırparak ölçekle
    sw, sh = im.size
    scale = max(width / sw, height / sh)
    nw, nh = max(width, round(sw * scale)), max(height, round(sh * scale))
    im = im.resize((nw, nh), Image.LANCZOS)
    left, top = (nw - width) // 2, (nh - height) // 2
    im = im.crop((left, top, left + width, top + height))
    return np.asarray(im, dtype=np.uint8).copy()


def looks_like_photo(rgb: np.ndarray) -> bool:
    """Düz renkli çizimde piksellerin çoğu tek renkli bir komşulukta durur;
    fotoğrafta neredeyse hiçbir komşuluk düz değildir."""
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    mean = cv2.blur(g, (3, 3))
    var = cv2.blur(g * g, (3, 3)) - mean * mean
    not_flat = float(np.mean(var > 4.0))
    return not_flat > 0.5


# ---------------------------------------------------------------- 2-4. renk indirme
def smooth(rgb: np.ndarray) -> np.ndarray:
    return cv2.bilateralFilter(rgb, d=9, sigmaColor=40, sigmaSpace=7)


def quantize(rgb: np.ndarray, n_colors: int, seed: int = 0) -> tuple[np.ndarray, np.ndarray]:
    """Döner: (renk indeksi haritası int32 HxW, palet Lab Kx3)."""
    h, w, _ = rgb.shape
    lab = rgb2lab(rgb).reshape(-1, 3).astype(np.float32)
    rng = np.random.default_rng(seed)
    n_sample = min(len(lab), 120_000)
    idx = rng.choice(len(lab), size=n_sample, replace=False)
    idx.sort()
    sample = lab[idx]
    n_unique = len(np.unique(np.round(sample, 1), axis=0))
    k = max(1, min(n_colors, n_unique))
    km = KMeans(n_clusters=k, n_init=4, random_state=seed, max_iter=300)
    km.fit(sample)
    centers = km.cluster_centers_.astype(np.float32)
    labels = np.empty(len(lab), dtype=np.int32)
    step = 200_000
    for s in range(0, len(lab), step):
        chunk = lab[s : s + step]
        dist = ((chunk[:, None, :] - centers[None, :, :]) ** 2).sum(-1)
        labels[s : s + step] = dist.argmin(1)
    labels = labels.reshape(h, w)
    return labels, centers


def merge_close_colors(cmap: np.ndarray, centers: np.ndarray, threshold: float = 4.0) -> tuple[np.ndarray, np.ndarray]:
    k = len(centers)
    parent = list(range(k))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    counts = np.bincount(cmap.ravel(), minlength=k)
    for i in range(k):
        for j in range(i + 1, k):
            de = float(deltaE_ciede2000(centers[i][None], centers[j][None])[0])
            if de < threshold:
                a, b = find(i), find(j)
                if a != b:
                    # kalabalık olan kök olsun
                    if counts[a] >= counts[b]:
                        parent[b] = a
                    else:
                        parent[a] = b
    roots = sorted({find(i) for i in range(k) if counts[i] > 0})
    remap = np.zeros(k, dtype=np.int32)
    for i in range(k):
        remap[i] = roots.index(find(i)) if counts[i] > 0 else 0
    return remap[cmap], centers[roots]


# ---------------------------------------------------------------- 5-7. bölgeler
def components(cmap: np.ndarray) -> np.ndarray:
    """Her renk için 4-komşuluklu bağlı bileşenler; tek tip etiket haritası (int32)."""
    labels = np.full(cmap.shape, -1, dtype=np.int32)
    nxt = 0
    for c in np.unique(cmap):
        mask = (cmap == c).astype(np.uint8)
        n, lab = cv2.connectedComponents(mask, connectivity=4, ltype=cv2.CV_32S)
        sel = lab > 0
        labels[sel] = lab[sel] - 1 + nxt
        nxt += n - 1
    return labels


def boundary_mask(labels: np.ndarray) -> np.ndarray:
    """4-komşularından biri farklı kimlikte olan pikseller."""
    b = np.zeros(labels.shape, dtype=bool)
    dh = labels[:, 1:] != labels[:, :-1]
    dv = labels[1:, :] != labels[:-1, :]
    b[:, 1:] |= dh
    b[:, :-1] |= dh
    b[1:, :] |= dv
    b[:-1, :] |= dv
    return b


def distance_to_boundary(labels: np.ndarray) -> np.ndarray:
    """Her pikselin en yakın sınır pikseline (görsel kenarı da sınır) uzaklığı."""
    inner = (~boundary_mask(labels)).astype(np.uint8)
    padded = np.pad(inner, 1, constant_values=0)
    dist = cv2.distanceTransform(padded, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    return dist[1:-1, 1:-1]


def region_max(labels: np.ndarray, values: np.ndarray, n: int) -> tuple[np.ndarray, np.ndarray]:
    """Her bölgede en büyük değer ve onun düz indeksi (eşitlikte en küçük indeks)."""
    flat_l = labels.ravel()
    flat_v = values.ravel()
    order = np.lexsort((-flat_v, flat_l))  # kararlı: eşitlikte düz indeks sırası
    sorted_l = flat_l[order]
    first = np.searchsorted(sorted_l, np.arange(n))
    pos = order[first]
    return flat_v[pos], pos


def shared_boundaries(labels: np.ndarray, n: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(a, b, uzunluk) çiftleri; her iki yön dahil."""
    a = np.concatenate([labels[:, :-1].ravel(), labels[:-1, :].ravel()])
    b = np.concatenate([labels[:, 1:].ravel(), labels[1:, :].ravel()])
    m = a != b
    a, b = a[m].astype(np.int64), b[m].astype(np.int64)
    key = np.concatenate([a * n + b, b * n + a])
    uk, cnt = np.unique(key, return_counts=True)
    return (uk // n).astype(np.int64), (uk % n).astype(np.int64), cnt


def merge_small(cmap: np.ndarray, min_area: int, log=print) -> tuple[np.ndarray, np.ndarray]:
    """Küçük/ince bölgeleri en uzun ortak sınırlı komşunun rengine boyar.
    Değişiklik kalmayana dek tekrarlar. Döner: (renk haritası, etiket haritası)."""
    cmap = cmap.copy()
    for it in range(200):
        labels = components(cmap)
        n = int(labels.max()) + 1
        area = np.bincount(labels.ravel(), minlength=n)
        dist = distance_to_boundary(labels)
        radius, _ = region_max(labels, dist, n)
        small = (area < min_area) | (radius < MIN_RADIUS)
        if not small.any() or n == 1:
            return cmap, labels
        ra, rb, rc = shared_boundaries(labels, n)
        # her küçük bölge için en uzun sınırlı komşu (eşitlikte küçük kimlik)
        order = np.lexsort((rb, -rc, ra))
        ra, rb = ra[order], rb[order]
        first_idx = np.searchsorted(ra, np.arange(n))
        has = first_idx < len(ra)
        has[has] &= ra[first_idx[has]] == np.arange(n)[has]
        best = np.full(n, -1, dtype=np.int64)
        best[has] = rb[first_idx[has]]
        region_color = np.zeros(n, dtype=np.int32)
        region_color[labels.ravel()] = cmap.ravel()
        # yalnızca "daha büyük" komşuya katıl -> döngü olmaz; zincirleri köke izle
        target = np.arange(n)
        cand = small & (best >= 0)
        bigger = (area[best.clip(0)] > area) | ((area[best.clip(0)] == area) & (best > np.arange(n)))
        cand &= bigger
        target[cand] = best[cand]
        for _ in range(64):
            nt = target[target]
            if np.array_equal(nt, target):
                break
            target = nt
        new_color = region_color[target]
        changed = int((new_color != region_color).sum())
        log(f"  tur {it + 1}: {n} bölge, {int(small.sum())} küçük, {changed} yeniden renklendi")
        if changed == 0:
            # küçük bölgeler aynı renkli komşuya bağlı ama birleşmiyor olamaz; yine de güvenli çıkış
            return cmap, labels
        cmap = new_color[labels]
    raise RuntimeError("küçük bölge birleştirme yakınsamadı")


# ---------------------------------------------------------------- 8. kontur
def render_lines(labels: np.ndarray) -> Image.Image:
    b = boundary_mask(labels).astype(np.float32)
    soft = cv2.GaussianBlur(b, (0, 0), sigmaX=0.6)
    alpha = np.clip(np.maximum(b * 0.85, soft * 1.6), 0, 1)
    h, w = labels.shape
    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[..., 0], out[..., 1], out[..., 2] = LINE_RGB
    out[..., 3] = np.round(alpha * 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


# ---------------------------------------------------------------- 12. renk sırası
def color_sort_key(lab: np.ndarray) -> tuple:
    """Bölüm 3 akışı:
    1. sıra: beyaz, açık maviler, koyu mavi, mor, pembe, bordo, kırmızılar, turuncular, sarı-turuncu
    2. sıra: toprak tonu, yeşiller, petrol, koyu kahve, siyaha yakınlar/griler, lacivertler, soluk mor, ten
    """
    L, a, b = (float(x) for x in lab)
    lch = lab2lch(np.array([[[L, a, b]]]))[0, 0]
    C, h = float(lch[1]), float(np.degrees(lch[2])) % 360
    rot = (h - 200) % 360  # mavi (~200-300) başa, sarı (~95) sona
    if L > 90 and C < 12:
        return (0, -L, 0.0)                         # beyazlar
    is_blue = 205 <= h < 300
    is_red = h < 35 or h >= 330
    if C < 10 or (L < 22 and not is_red):
        if is_blue and C >= 10:
            return (6, -L, rot)                     # lacivertler
        if 20 <= h < 100 and C >= 10:
            return (4, -L, rot)                     # koyu kahve
        return (5, -L, rot)                         # siyaha yakınlar, griler
    if L > 70 and C < 32 and not is_blue:
        return (7, (h - 250) % 360, -L)             # soluk mor, ten, açık bej
    if 35 <= h < 100 and C < 45:
        return (2, -L, rot)                         # toprak tonları
    if 100 <= h < 205:
        return (3, h, -L)                           # yeşiller -> petrol
    if is_blue:
        return (1, 0.0, -L)                         # açıktan koyuya maviler
    return (1, rot, -L)                             # mor, pembe, bordo, kırmızı, turuncu, sarı


def sort_palette(centers_lab: np.ndarray) -> list[int]:
    keys = [(color_sort_key(c), i) for i, c in enumerate(centers_lab)]
    return [i for _, i in sorted(keys)]


def lab_to_hex(lab: np.ndarray) -> str:
    from skimage.color import lab2rgb

    rgb = lab2rgb(np.asarray(lab, dtype=np.float64)[None, None, :])[0, 0]
    r, g, b = (int(round(float(np.clip(v, 0, 1)) * 255)) for v in rgb)
    return f"#{r:02X}{g:02X}{b:02X}"


# ---------------------------------------------------------------- ana akış
@dataclass
class PageResult:
    page: dict
    labels: np.ndarray
    lines: Image.Image
    thumb: Image.Image


def build_page(rgb: np.ndarray, page_id: str, title: str, n_colors: int, min_area: int, log=print) -> PageResult:
    h, w, _ = rgb.shape
    if looks_like_photo(rgb):
        log("UYARI: girdi fotoğraf gibi görünüyor. En iyi sonuç düz renkli illüstrasyonlardan çıkar.")
    log("yumuşatma...")
    sm = smooth(rgb)
    log(f"K-means ({n_colors} renk)...")
    cmap, centers = quantize(sm, n_colors)
    cmap, centers = merge_close_colors(cmap, centers)
    log(f"  yakın renkler birleşti: {len(centers)} renk")
    log("küçük bölgeler birleştiriliyor...")
    cmap, labels = merge_small(cmap, min_area, log=log)
    # kullanılmayan renkleri at, sırala
    used = np.unique(cmap)
    order = [int(i) for i in used[sort_palette(centers[used])]]
    if len(order) > len(SYMBOLS):
        raise ValueError(f"{len(order)} renk var, en fazla {len(SYMBOLS)} desteklenir")
    color_remap = np.full(len(centers), -1, dtype=np.int32)
    for new, old in enumerate(order):
        color_remap[old] = new
    cmap = color_remap[cmap]
    # renk değeri: o renge atanan yumuşatılmış piksellerin ortalaması
    k = len(order)
    flat = cmap.ravel()
    cnt = np.bincount(flat, minlength=k).astype(np.float64)
    means = np.stack([np.bincount(flat, weights=sm[..., ch].ravel().astype(np.float64), minlength=k) for ch in range(3)], 1)
    means = np.round(means / cnt[:, None]).astype(int)
    palette = [{"symbol": SYMBOLS[i], "hex": "#{:02X}{:02X}{:02X}".format(*means[i])} for i in range(k)]

    # 7. aynı renkli komşular tek bölge; kimlikler 0'dan
    labels = components(cmap)
    n = int(labels.max()) + 1
    if n > MAX_REGIONS:
        raise ValueError(f"bölge sayısı {n} > {MAX_REGIONS}")
    # konum sırasına göre yeniden numaralandır (ilk görüldüğü piksel sırası)
    _, first_pos = np.unique(labels.ravel(), return_index=True)
    rank = np.argsort(np.argsort(first_pos))
    labels = rank[labels].astype(np.int32)

    area = np.bincount(labels.ravel(), minlength=n)
    region_color = np.zeros(n, dtype=np.int32)
    region_color[labels.ravel()] = cmap.ravel()
    dist = distance_to_boundary(labels)
    radius, label_pos = region_max(labels, dist, n)

    # bbox
    ys, xs = np.divmod(np.arange(h * w, dtype=np.int64), w)
    fl = labels.ravel()
    x0 = np.full(n, w, np.int64); y0 = np.full(n, h, np.int64)
    x1 = np.zeros(n, np.int64); y1 = np.zeros(n, np.int64)
    np.minimum.at(x0, fl, xs); np.minimum.at(y0, fl, ys)
    np.maximum.at(x1, fl, xs); np.maximum.at(y1, fl, ys)

    # 11. kontrol noktaları
    ok = (dist.ravel() >= SAMPLE_CLEARANCE + 1)
    elig = np.nonzero(ok)[0]
    el = fl[elig]
    o = np.argsort(el, kind="stable")
    elig, el = elig[o], el[o]
    starts = np.searchsorted(el, np.arange(n))
    ends = np.searchsorted(el, np.arange(n), side="right")

    regions = []
    for r in range(n):
        lp = int(label_pos[r])
        ly, lx = divmod(lp, w)
        size = int(round(min(max(float(radius[r]) * 1.1, 5), 64)))
        s, e = int(starts[r]), int(ends[r])
        if e > s:
            cnt_r = e - s
            if cnt_r <= MAX_SAMPLES:
                pick = elig[s:e]
            else:
                # bölgeye yayılmış örnekler, bölge kimliğiyle tohumlanmış (deterministik)
                idx = np.sort(np.random.default_rng(r).choice(cnt_r, size=MAX_SAMPLES, replace=False))
                pick = elig[s:e][idx]
            samples = [[int(p % w), int(p // w)] for p in pick]
        else:
            samples = [[lx, ly]]
        regions.append({
            "id": r,
            "color": int(region_color[r]),
            "area": int(area[r]),
            "bbox": [int(x0[r]), int(y0[r]), int(x1[r]), int(y1[r])],
            "label": {"x": lx, "y": ly, "size": size},
            "samples": samples,
        })

    page = {
        "version": 1,
        "id": page_id,
        "title": title,
        "width": w,
        "height": h,
        "palette": palette,
        "regions": regions,
    }
    lines = render_lines(labels)
    # küçük resim: renkli sonuç + çizgiler
    pal_rgb = np.array([[int(p["hex"][i : i + 2], 16) for i in (1, 3, 5)] for p in palette], dtype=np.uint8)
    colored = Image.fromarray(pal_rgb[region_color[labels]], "RGB").convert("RGBA")
    colored.alpha_composite(lines)
    thumb = colored.convert("RGB")
    thumb.thumbnail((360, 510), Image.LANCZOS)
    return PageResult(page, labels, lines, thumb)


def encode_regions(labels: np.ndarray) -> bytes:
    raw = labels.astype("<u2").tobytes(order="C")
    return gzip.compress(raw, compresslevel=9, mtime=0)


def decode_regions(data: bytes, width: int, height: int) -> np.ndarray:
    return np.frombuffer(gzip.decompress(data), dtype="<u2").reshape(height, width)


def write_package(res: PageResult, out_root: Path) -> Path:
    d = out_root / res.page["id"]
    d.mkdir(parents=True, exist_ok=True)
    (d / "page.json").write_text(json.dumps(res.page, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (d / "regions.bin").write_bytes(encode_regions(res.labels))
    res.lines.save(d / "lines.png", optimize=True)
    res.thumb.save(d / "thumb.png", optimize=True)
    update_index(out_root, res.page)
    return d


def update_index(out_root: Path, page: dict) -> None:
    idx_path = out_root / "index.json"
    data = {"version": 1, "pages": []}
    if idx_path.exists():
        data = json.loads(idx_path.read_text(encoding="utf-8"))
    entry = {
        "id": page["id"],
        "title": page["title"],
        "colors": len(page["palette"]),
        "regions": len(page["regions"]),
        "totalArea": sum(r["area"] for r in page["regions"]),
    }
    pages = [p for p in data["pages"] if p["id"] != page["id"]] + [entry]
    pages.sort(key=lambda p: (p["colors"], p["id"]))
    data["pages"] = pages
    idx_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def main(argv=None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except Exception:
            pass
    ap = argparse.ArgumentParser(description="Görselden sayılarla boyama sayfası üretir.")
    ap.add_argument("input", type=Path)
    ap.add_argument("--id", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--colors", type=int, default=37)
    ap.add_argument("--min-area", type=int, default=180)
    ap.add_argument("--out", type=Path, default=REPO / "public" / "pages")
    args = ap.parse_args(argv)
    if not 2 <= args.colors <= 37:
        ap.error("--colors 2..37 olmalı")
    rgb = load_image(args.input)
    res = build_page(rgb, args.id, args.title, args.colors, args.min_area)
    d = write_package(res, args.out)
    regs = res.page["regions"]
    smallest = min(regs, key=lambda r: r["area"])
    print(f"yazıldı: {d}")
    print(f"bölge sayısı: {len(regs)}")
    print(f"renk sayısı: {len(res.page['palette'])}")
    print(f"en küçük bölge: #{smallest['id']} ({smallest['area']} px)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
