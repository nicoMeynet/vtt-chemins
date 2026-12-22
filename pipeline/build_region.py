"""Construit les données d'une région : chemins swissTLM3D + pentes swissALTI3D.

Usage :
    python pipeline/build_region.py "Vionnaz" --rayon 10
    python pipeline/build_region.py "Champéry" --rayon 8 --id champery

Produit web/data/<id>.geojson et met à jour web/data/regions.json.
"""
from __future__ import annotations

import argparse
import json
import re
import unicodedata
from pathlib import Path

import numpy as np
import requests
from pyproj import Transformer
from shapely.geometry import LineString
from shapely.ops import substring

from dem import DEM
from fetch_paths import fetch_paths

ROOT = Path(__file__).resolve().parent.parent
TO_WGS84 = Transformer.from_crs(2056, 4326, always_xy=True)

STEP = 5.0         # échantillonnage altitude (m)
PIECE = 50.0       # longueur cible d'un segment coloré (m)
SMOOTH = 15.0      # lissage de l'altitude (m), contre le bruit du MNT
MAX_WIN = 20.0     # fenêtre pour la pente maximale (m)

# Codes swissTLM3D "objektart" -> catégorie de l'app (None = ignoré).
# Vérifié sur la carte nationale : routes dès 3 m = route blanche, 2 m = ligne noire continue,
# 1 m = traitillé large, trace balisée = pointillé.
OBJEKTART = {
    0: None,  # Ausfahrt (autoroute)
    1: None,  # Einfahrt (autoroute)
    2: None,  # Autobahn
    3: None,  # Raststätte
    4: "route",   # Verbindung
    5: "route",   # Zufahrt
    6: "route",   # Dienstzufahrt
    8: "route",   # 10m Strasse
    9: "route",   # 6m Strasse
    10: "route",  # 4m Strasse
    11: "route",  # 3m Strasse
    12: "route",  # Platz
    13: None,     # Autozug
    14: None,     # Fähre
    15: "c2",     # 2m Weg (ligne continue)
    16: "s1",     # 1m Weg (traitillé large)
    17: "s1",     # 1m Wegfragment
    18: "c2",     # 2m Wegfragment
    19: "spur",   # Markierte Spur
    20: "route",  # 8m Strasse
    21: None,     # Autostrasse
    22: None,     # Klettersteig
    23: None,     # Provisorium
}

BELAG = {100: 1, 200: 2}  # 1 = dur, 2 = naturel, 0 = inconnu


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def geocode(place: str) -> tuple[float, float, str]:
    r = requests.get("https://api3.geo.admin.ch/rest/services/api/SearchServer",
                     params={"searchText": place, "type": "locations", "sr": 2056, "limit": 10},
                     timeout=30).json()["results"]
    if not r:
        raise SystemExit(f"Lieu introuvable : {place}")
    # on préfère un nom de localité (gazetteer) à la commune entière
    best = next((x for x in r if x["attrs"].get("objectclass") == "TLM_SIEDLUNGSNAME"), r[0])
    a = best["attrs"]
    label = re.sub(r"<[^>]+>", "", a["label"])
    return a["y"], a["x"], label  # l'API inverse x/y en LV95


def moving_average(z: np.ndarray, n: int) -> np.ndarray:
    if n <= 1 or len(z) < 3:
        return z
    n = min(n, len(z) if len(z) % 2 else len(z) - 1)
    pad = n // 2
    zp = np.pad(z, pad, mode="edge")
    return np.convolve(zp, np.ones(n) / n, mode="valid")


def profile(line: LineString, dem: DEM):
    L = line.length
    d = np.linspace(0, L, max(2, int(np.ceil(L / STEP)) + 1))
    pts = [line.interpolate(x) for x in d]
    z = dem.sample(np.array([p.x for p in pts]), np.array([p.y for p in pts]))
    ok = ~np.isnan(z)
    if ok.sum() < 2:
        return d, None
    z = np.interp(d, d[ok], z[ok])
    z = moving_average(z, int(round(SMOOTH / STEP)) | 1)
    return d, z


def to_wgs(coords):
    xs, ys = zip(*coords)
    lon, lat = TO_WGS84.transform(xs, ys)
    return [[round(a, 6), round(b, 6)] for a, b in zip(lon, lat)]


def segment(line: LineString, props: dict, dem: DEM, out: list):
    L = line.length
    if L < 1:
        return
    d, z = profile(line, dem)
    n = max(1, int(round(L / PIECE)))
    edges = np.linspace(0, L, n + 1)
    win = max(1, int(round(MAX_WIN / STEP)))
    for a, b in zip(edges[:-1], edges[1:]):
        piece = substring(line, a, b)
        if piece.length < 0.5 or piece.geom_type != "LineString":
            continue
        piece = piece.simplify(0.5)
        coords = list(piece.coords)
        f = dict(props)
        f["l"] = round(b - a)
        if z is not None:
            za, zb = np.interp(a, d, z), np.interp(b, d, z)
            # pente maximale sur une fenêtre glissante de ~20 m
            i0, i1 = np.searchsorted(d, a), np.searchsorted(d, b, side="right")
            zz = z[max(0, i0 - 1):min(len(z), i1 + 1)]
            if len(zz) > win:
                gmax = np.max(np.abs(zz[win:] - zz[:-win])) / (win * STEP) * 100
            else:
                gmax = abs(zb - za) / (b - a) * 100
            g = abs(zb - za) / (b - a) * 100
            if zb > za:  # orienté vers la descente : la flèche indique le sens descendant
                coords.reverse()
            f["s"] = round(float(g), 1)
            f["m"] = round(float(max(g, gmax)), 1)
            f["zh"] = int(round(max(za, zb)))
            f["zb"] = int(round(min(za, zb)))
        out.append({"type": "Feature", "properties": f,
                    "geometry": {"type": "LineString", "coordinates": to_wgs(coords)}})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("lieu")
    ap.add_argument("--rayon", type=float, default=10, help="demi-côté du carré en km")
    ap.add_argument("--id")
    args = ap.parse_args()

    E, N, label = geocode(args.lieu)
    rid = args.id or slug(args.lieu)
    r = args.rayon * 1000
    bbox = (E - r, N - r, E + r, N + r)
    print(f"{label} ({E:.0f}, {N:.0f}) – carré de {2 * args.rayon:g} km")

    cache = ROOT / "cache" / rid
    raw = fetch_paths(bbox, cache / "paths.json")
    print(f"  {len(raw)} tronçons swissTLM3D")
    dem = DEM(bbox, ROOT / "cache" / "dem")

    out: list = []
    for i, feat in enumerate(raw):
        p = feat["properties"]
        cat = OBJEKTART.get(p["objektart"], "autre")
        if cat is None:
            continue
        props = {"t": cat, "o": p["objektart"], "b": BELAG.get(p["belagsart"], 0),
                 "r": p["verkehrsbeschraenkung"]}
        if p.get("strassenname"):
            props["n"] = p["strassenname"]
        g = feat["geometry"]
        parts = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
        for part in parts:
            pts = [(c[0], c[1]) for c in part]
            if len(pts) >= 2:
                segment(LineString(pts), props, dem, out)
        if (i + 1) % 2000 == 0:
            print(f"  pentes: {i + 1}/{len(raw)}")

    data_dir = ROOT / "web" / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / f"{rid}.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": out}, separators=(",", ":"), ensure_ascii=False))

    lon0, lat0 = TO_WGS84.transform(bbox[0], bbox[1])
    lon1, lat1 = TO_WGS84.transform(bbox[2], bbox[3])
    clon, clat = TO_WGS84.transform(E, N)
    idx_path = data_dir / "regions.json"
    regions = json.loads(idx_path.read_text()) if idx_path.exists() else []
    regions = [x for x in regions if x["id"] != rid]
    regions.append({"id": rid, "nom": args.lieu, "rayon_km": args.rayon,
                    "centre": [round(clon, 5), round(clat, 5)],
                    "bbox": [round(lon0, 5), round(lat0, 5), round(lon1, 5), round(lat1, 5)],
                    "fichier": f"data/{rid}.geojson"})
    regions.sort(key=lambda x: x["nom"])
    idx_path.write_text(json.dumps(regions, indent=2, ensure_ascii=False))
    size = (data_dir / f"{rid}.geojson").stat().st_size / 1e6
    print(f"OK : {len(out)} segments, {size:.1f} Mo -> web/data/{rid}.geojson")


if __name__ == "__main__":
    main()
