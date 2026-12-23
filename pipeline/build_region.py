"""Calcule les dalles de données (5 × 5 km, LV95) qui couvrent une zone :
chemins swissTLM3D + pentes swissALTI3D.

Usage :
    python pipeline/build_region.py "Vionnaz" --rayon 10      # carré de 20 km autour de Vionnaz
    python pipeline/build_region.py "Champéry" --rayon 8 --force
    python pipeline/build_region.py "7.01020,46.25050" --rayon 10   # lon,lat WGS84

Chaque dalle est écrite dans web/data/dalles/<E>_<N>.geojson (coin sud-ouest en km LV95)
et listée dans web/data/dalles.json. Les dalles déjà calculées sont sautées (sauf --force).
"""
from __future__ import annotations

import argparse
import json
import math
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


def geocode(place: str) -> tuple[float, float, str, str]:
    """E, N (LV95), libellé complet et nom court (vide pour des coordonnées)."""
    # « lon,lat » en WGS84 (c'est ce que propose l'app pour une zone manquante)
    m = re.fullmatch(r"\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*", place)
    if m:
        lon, lat = float(m[1]), float(m[2])
        E, N = Transformer.from_crs(4326, 2056, always_xy=True).transform(lon, lat)
        return E, N, f"{lat:.5f}, {lon:.5f}", ""
    r = requests.get("https://api3.geo.admin.ch/rest/services/api/SearchServer",
                     params={"searchText": place, "type": "locations", "sr": 2056, "limit": 10},
                     timeout=30).json()["results"]
    if not r:
        raise SystemExit(f"Lieu introuvable : {place}")
    # on préfère un nom de localité (gazetteer) à la commune entière
    towns = [x for x in r if x["attrs"].get("objectclass") == "TLM_SIEDLUNGSNAME"]
    # à choix, le nom exact d'abord : « Martigny » et non Martigny-Croix
    exact = [x for x in towns if re.search(rf"<b>\s*{re.escape(place.strip())}\s*</b>", x["attrs"]["label"], re.I)]
    best = (exact or towns or r)[0]
    a = best["attrs"]
    label = re.sub(r"<[^>]+>", "", a["label"])
    bold = re.search(r"<b>(.*?)</b>", a["label"], re.S)
    name = " ".join(bold[1].split()) if bold else place.strip()
    return a["y"], a["x"], label, name  # l'API inverse x/y en LV95


def register_region(path: Path, name: str, E: float, N: float, radius: float):
    """Ajoute la région à la liste proposée dans l'app (triée par nom)."""
    regions = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    lon, lat = TO_WGS84.transform(E, N)
    regions = [r for r in regions if r["nom"] != name]
    regions.append({"nom": name, "centre": [round(lon, 5), round(lat, 5)], "rayon": radius})
    regions.sort(key=lambda r: unicodedata.normalize("NFD", r["nom"]).lower())
    path.write_text("[\n " + ",\n ".join(json.dumps(r, ensure_ascii=False) for r in regions) + "\n]\n", encoding="utf-8")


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


CELL = 5000  # taille des dalles (m)


def cell_of(x: float, y: float) -> tuple[int, int]:
    return int(x // CELL) * CELL // 1000, int(y // CELL) * CELL // 1000


def segment(line: LineString, props: dict, dem: DEM, out: dict):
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
        mid = piece.interpolate(0.5, normalized=True)
        cell = cell_of(mid.x, mid.y)  # chaque segment appartient à une seule dalle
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
        out.setdefault(cell, []).append({"type": "Feature", "properties": f,
                    "geometry": {"type": "LineString", "coordinates": to_wgs(coords)}})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("lieu")
    ap.add_argument("--rayon", type=float, default=10, help="demi-côté du carré en km")
    ap.add_argument("--nom", default="", help="nom affiché dans la liste des régions (utile avec des coordonnées)")
    ap.add_argument("--force", action="store_true", help="recalculer les dalles existantes")
    args = ap.parse_args()

    E, N, label, name = geocode(args.lieu)
    name = args.nom.strip() or name
    r = args.rayon * 1000
    print(f"{label} ({E:.0f}, {N:.0f}) – carré de {2 * args.rayon:g} km")

    data_dir = ROOT / "web" / "data"
    cell_dir = data_dir / "dalles"
    cell_dir.mkdir(parents=True, exist_ok=True)
    idx_path = data_dir / "dalles.json"
    index = json.loads(idx_path.read_text()) if idx_path.exists() else {"taille_km": CELL // 1000, "dalles": []}
    existing = set(index["dalles"])

    x0, y0 = math.floor((E - r) / CELL) * CELL, math.floor((N - r) / CELL) * CELL
    x1, y1 = math.ceil((E + r) / CELL) * CELL, math.ceil((N + r) / CELL) * CELL
    cells = [(x // 1000, y // 1000) for x in range(x0, x1, CELL) for y in range(y0, y1, CELL)]
    key = lambda c: f"{c[0]}_{c[1]}"
    todo = [c for c in cells if args.force or key(c) not in existing]
    print(f"  {len(cells)} dalles dans la zone, {len(todo)} à calculer")
    if not todo:
        if name:
            register_region(data_dir / "regions.json", name, E, N, args.rayon)
        return

    bx0 = min(c[0] for c in todo) * 1000; by0 = min(c[1] for c in todo) * 1000
    bx1 = max(c[0] for c in todo) * 1000 + CELL; by1 = max(c[1] for c in todo) * 1000 + CELL
    bbox = (bx0, by0, bx1, by1)
    raw = fetch_paths(bbox, ROOT / "cache" / "chemins" / f"{bx0}_{by0}_{bx1}_{by1}.json")
    print(f"  {len(raw)} tronçons swissTLM3D")
    dem = DEM(bbox, ROOT / "cache" / "dem")

    out: dict = {}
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

    total = 0
    for c in todo:
        feats = out.get(c, [])
        total += len(feats)
        (cell_dir / f"{key(c)}.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":"), ensure_ascii=False))
        existing.add(key(c))
    index["dalles"] = sorted(existing)
    idx_path.write_text(json.dumps(index, indent=1))
    if name:
        register_region(data_dir / "regions.json", name, E, N, args.rayon)
    print(f"OK : {len(todo)} dalles, {total} segments -> web/data/dalles/")


if __name__ == "__main__":
    main()
