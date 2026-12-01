"""Build assets/geo.js from Natural Earth (public domain) vectors.

The site never fetches these files at runtime. Commit the generated geo.js
so the footprints map works offline, with no API key.

Sources (https://www.naturalearthdata.com/, public domain):
  ne_110m_admin_0_countries.geojson
  ne_50m_admin_1_states_provinces.geojson
  ne_50m_populated_places.geojson

Usage:
  python3 tools/build_geo.py /tmp/geo > assets/geo.js
"""
import json
import sys
from collections import defaultdict
from pathlib import Path


def load(folder, name):
    return json.loads((Path(folder) / name).read_text())


def ring_area(ring):
    area = 0.0
    for i in range(len(ring) - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        area += x1 * y2 - x2 * y1
    return abs(area) / 2


def extent(ring):
    xs = [p[0] for p in ring]
    ys = [p[1] for p in ring]
    return max(xs) - min(xs), max(ys) - min(ys)


def simplify_ring(ring):
    if len(ring) < 4:
        return ring
    w, h = extent(ring)
    span = max(w, h)
    if span < 1.2:
        step = 0.02
    elif span < 6:
        step = 0.08
    elif span < 20:
        step = 0.18
    else:
        step = 0.35
    out = [ring[0]]
    for p in ring[1:]:
        q = out[-1]
        if abs(p[0] - q[0]) + abs(p[1] - q[1]) >= step:
            out.append(p)
    if out[0] != out[-1]:
        out.append(out[0])
    if len(out) < 4:
        # Keep a coarse sample so tiny countries stay clickable.
        n = len(ring)
        take = min(n, 8)
        out = [ring[int(i * (n - 1) / (take - 1))] for i in range(take)]
        if out[0] != out[-1]:
            out.append(out[0])
    return [[round(x, 2), round(y, 2)] for x, y in out]


def geom_rings(geom):
    if not geom:
        return []
    if geom["type"] == "Polygon":
        return [geom["coordinates"][0]]
    if geom["type"] == "MultiPolygon":
        return [poly[0] for poly in geom["coordinates"]]
    return []


def clean_geom(geom, min_area=0.02):
    rings = geom_rings(geom)
    if not rings:
        return None
    ranked = sorted(rings, key=ring_area, reverse=True)
    largest = ring_area(ranked[0]) or 1
    kept = []
    for ring in ranked:
        if ring is not ranked[0] and ring_area(ring) < max(min_area, largest * 0.015):
            continue
        simple = simplify_ring(ring)
        if len(simple) >= 4:
            kept.append(simple)
    if not kept:
        return None
    if len(kept) == 1:
        return {"type": "Polygon", "coordinates": [kept[0]]}
    return {"type": "MultiPolygon", "coordinates": [[r] for r in kept]}


def centroid(geom):
    rings = geom_rings(geom)
    if not rings:
        return 0, 0
    ring = max(rings, key=ring_area)
    lng = sum(p[0] for p in ring) / len(ring)
    lat = sum(p[1] for p in ring) / len(ring)
    return round(lat, 3), round(lng, 3)


def main():
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/geo")
    countries = load(folder, "ne_110m_admin_0_countries.geojson")["features"]
    admin = load(folder, "ne_50m_admin_1_states_provinces.geojson")["features"]
    places = load(folder, "ne_50m_populated_places.geojson")["features"]

    world_features = []
    for f in countries:
        pr = f["properties"]
        if pr.get("ADMIN") == "Antarctica":
            continue
        geom = clean_geom(f["geometry"], min_area=0.05)
        if not geom:
            continue
        cid = pr.get("ADM0_A3") or pr.get("ISO_A3")
        lat, lng = centroid(f["geometry"])
        name = pr.get("NAME_ZH") or pr.get("NAME") or pr.get("ADMIN")
        world_features.append({
            "type": "Feature",
            "properties": {
                "id": cid,
                "name": name,
                "continent": pr.get("CONTINENT") or "",
                "lat": lat,
                "lng": lng,
            },
            "geometry": geom,
        })

    # Taiwan is a separate 110m country; add it to the China province layer.
    taiwan = next((f for f in world_features if f["properties"]["id"] == "TWN"), None)

    prov_features = []
    for f in admin:
        pr = f["properties"]
        if pr.get("adm0_a3") != "CHN":
            continue
        geom = clean_geom(f["geometry"], min_area=0.01)
        if not geom:
            continue
        lat, lng = centroid(f["geometry"])
        prov_features.append({
            "type": "Feature",
            "properties": {
                "id": pr.get("iso_3166_2") or pr.get("name"),
                "name": pr.get("name_zh") or pr.get("name"),
                "lat": lat,
                "lng": lng,
            },
            "geometry": geom,
        })
    if taiwan:
        prov_features.append({
            "type": "Feature",
            "properties": {
                "id": "TWN",
                "name": "台湾省",
                "lat": taiwan["properties"]["lat"],
                "lng": taiwan["properties"]["lng"],
            },
            "geometry": taiwan["geometry"],
        })

    by_country = defaultdict(list)
    for f in places:
        pr = f["properties"]
        cid = pr.get("ADM0_A3")
        if not cid or cid == "CHN":
            continue
        name = pr.get("NAME_ZH") or pr.get("NAME")
        if not name:
            continue
        by_country[cid].append((pr.get("POP_MAX") or 0, name, pr.get("LATITUDE"), pr.get("LONGITUDE")))

    cities = {}
    for cid, rows in by_country.items():
        rows.sort(reverse=True)
        seen = set()
        out = []
        for pop, name, lat, lng in rows:
            if name in seen:
                continue
            seen.add(name)
            out.append({"name": name, "lat": round(float(lat), 3), "lng": round(float(lng), 3)})
            if len(out) >= 6:
                break
        if out:
            cities[cid] = out

    world = {"type": "FeatureCollection", "features": world_features}
    china = {"type": "FeatureCollection", "features": prov_features}
    payload = (
        "// Generated by tools/build_geo.py from Natural Earth (public domain). Do not edit by hand.\n"
        "// Countries: Natural Earth 110m admin-0. China provinces: Natural Earth 50m admin-1.\n"
        "// City names: Natural Earth 50m populated places (NAME_ZH), top cities by population.\n"
        "const WORLD_FC = " + json.dumps(world, ensure_ascii=False, separators=(",", ":")) + ";\n"
        "const CHINA_FC = " + json.dumps(china, ensure_ascii=False, separators=(",", ":")) + ";\n"
        "const CITY_BY_COUNTRY = " + json.dumps(cities, ensure_ascii=False, separators=(",", ":")) + ";\n"
    )
    sys.stdout.write(payload)
    print(f"countries {len(world_features)} provinces {len(prov_features)} city-countries {len(cities)} bytes {len(payload)}", file=sys.stderr)


if __name__ == "__main__":
    main()
