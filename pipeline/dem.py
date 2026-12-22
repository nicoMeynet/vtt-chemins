"""Modèle de terrain swissALTI3D (2 m) : téléchargement par dalles de 1 km et échantillonnage."""
from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

import numpy as np
import rasterio
import requests
from pyproj import Transformer

STAC = "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items"
TO_WGS84 = Transformer.from_crs(2056, 4326, always_xy=True)
TILE_RE = re.compile(r"swissalti3d_(\d{4})_(\d{4})-(\d{4})")

session = requests.Session()
session.headers["User-Agent"] = "vtt-chemins/0.1"


def _list_tiles(bbox_lv95) -> dict[tuple[int, int], str]:
    x0, y0, x1, y1 = bbox_lv95
    lon0, lat0 = TO_WGS84.transform(x0, y0)
    lon1, lat1 = TO_WGS84.transform(x1, y1)
    url = f"{STAC}?bbox={lon0},{lat0},{lon1},{lat1}&limit=100"
    best: dict[tuple[int, int], tuple[int, str]] = {}
    while url:
        d = session.get(url, timeout=60).json()
        for it in d["features"]:
            m = TILE_RE.match(it["id"])
            year, e, n = int(m[1]), int(m[2]), int(m[3])
            href = next(a["href"] for a in it["assets"].values()
                        if a.get("eo:gsd") == 2.0 and a["href"].endswith(".tif"))
            if (e, n) not in best or best[(e, n)][0] < year:
                best[(e, n)] = (year, href)
        url = next((l["href"] for l in d.get("links", []) if l["rel"] == "next"), None)
    return {k: v[1] for k, v in best.items()}


def _download(args):
    href, dest = args
    if dest.exists():
        return
    r = session.get(href, timeout=120)
    r.raise_for_status()
    tmp = dest.with_suffix(".part")
    tmp.write_bytes(r.content)
    tmp.rename(dest)


class DEM:
    def __init__(self, bbox_lv95, cache_dir: Path):
        cache_dir.mkdir(parents=True, exist_ok=True)
        self.dir = cache_dir
        tiles = _list_tiles(bbox_lv95)
        jobs = [(href, cache_dir / f"{e}-{n}.tif") for (e, n), href in tiles.items()]
        print(f"  MNT: {len(jobs)} dalles de 1 km")
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(_download, jobs))
        self.available = set(tiles)

    @lru_cache(maxsize=600)
    def _tile(self, e: int, n: int):
        if (e, n) not in self.available:
            return None
        with rasterio.open(self.dir / f"{e}-{n}.tif") as src:
            a = src.read(1).astype(np.float32)
            if src.nodata is not None:
                a[a == src.nodata] = np.nan
            return a, src.transform

    def sample(self, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
        """Altitude interpolée (bilinéaire) en LV95 ; NaN hors couverture."""
        out = np.full(len(xs), np.nan, dtype=np.float64)
        es = np.floor(xs / 1000).astype(int)
        ns = np.floor(ys / 1000).astype(int)
        for e, n in set(zip(es.tolist(), ns.tolist())):
            t = self._tile(e, n)
            if t is None:
                continue
            a, tr = t
            m = (es == e) & (ns == n)
            # coordonnées pixel (centre de pixel = +0.5)
            col = (xs[m] - tr.c) / tr.a - 0.5
            row = (ys[m] - tr.f) / tr.e - 0.5
            c0 = np.clip(np.floor(col).astype(int), 0, a.shape[1] - 2)
            r0 = np.clip(np.floor(row).astype(int), 0, a.shape[0] - 2)
            fc = np.clip(col - c0, 0, 1)
            fr = np.clip(row - r0, 0, 1)
            z = (a[r0, c0] * (1 - fc) * (1 - fr) + a[r0, c0 + 1] * fc * (1 - fr)
                 + a[r0 + 1, c0] * (1 - fc) * fr + a[r0 + 1, c0 + 1] * fc * fr)
            out[m] = z
        return out
