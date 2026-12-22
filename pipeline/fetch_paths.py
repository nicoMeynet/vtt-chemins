"""Télécharge les routes et chemins swissTLM3D d'une emprise (LV95) via l'API geo.admin.ch.

L'endpoint `identify` renvoie au maximum ~200 objets par requête : on découpe
l'emprise en cases et on subdivise récursivement les cases saturées.
"""
from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

API = "https://api3.geo.admin.ch/rest/services/api/MapServer/identify"
LAYER = "ch.swisstopo.swisstlm3d-strassen"
SATURATION = 180  # au-delà, on considère la réponse tronquée

session = requests.Session()
session.headers["User-Agent"] = "vtt-chemins/0.1"


def _identify(box: tuple[float, float, float, float]) -> list[dict]:
    params = {
        "geometryType": "esriGeometryEnvelope",
        "geometry": ",".join(f"{v:.1f}" for v in box),
        "sr": 2056,
        "layers": f"all:{LAYER}",
        "tolerance": 0,
        "returnGeometry": "true",
        "geometryFormat": "geojson",
        "limit": 1000,
    }
    for attempt in range(5):
        try:
            r = session.get(API, params=params, timeout=60)
            r.raise_for_status()
            return r.json()["results"]
        except (requests.RequestException, ValueError):
            time.sleep(2 ** attempt)
    raise RuntimeError(f"échec identify pour {box}")


def _fetch_box(box) -> list[dict]:
    res = _identify(box)
    if len(res) < SATURATION or (box[2] - box[0]) < 60:
        return res
    x0, y0, x1, y1 = box
    xm, ym = (x0 + x1) / 2, (y0 + y1) / 2
    out = []
    for sub in [(x0, y0, xm, ym), (xm, y0, x1, ym), (x0, ym, xm, y1), (xm, ym, x1, y1)]:
        out.extend(_fetch_box(sub))
    return out


def fetch_paths(bbox: tuple[float, float, float, float], cache: Path, cell: float = 1000) -> list[dict]:
    """Retourne la liste dédupliquée des features GeoJSON (coordonnées LV95)."""
    if cache.exists():
        return json.loads(cache.read_text())
    x0, y0, x1, y1 = bbox
    boxes = []
    x = x0
    while x < x1:
        y = y0
        while y < y1:
            boxes.append((x, y, min(x + cell, x1), min(y + cell, y1)))
            y += cell
        x += cell
    features: dict[int, dict] = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        for i, res in enumerate(pool.map(_fetch_box, boxes), 1):
            for f in res:
                features[f["id"]] = {"id": f["id"], "geometry": f["geometry"], "properties": f["properties"]}
            if i % 50 == 0:
                print(f"  chemins: {i}/{len(boxes)} cases, {len(features)} tronçons")
    out = list(features.values())
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(out))
    return out
