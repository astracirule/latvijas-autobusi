"""Novadu un valstspilsētu robežas statistikas sadaļai (data/novadi.json).

Avots: VARAM "Administratīvās teritorijas – 2021 / 2026", https://data.gov.lv/dati/dataset/atr (CC0 1.0),
fails administrativas_teritorijas_2026.geojson (koordinātes LKS-92 TM, EPSG:3059).
Fails netiek lejupielādēts automātiski: robežas mainās reti, tāpēc to lejupielādē ar roku un palaiž
    python novadi_data.py <ceļš uz administrativas_teritorijas_2026.geojson>

Ko dara:
  - pārrēķina LKS-92 TM uz ģeogrāfiskajām koordinātēm (GRS80, apgrieztā Merkatora projekcija),
  - vienkāršo robežas ar Duglasa–Pekera metodi (pielaide 50 m: pietiek, lai vietu ieliktu pareizajā novadā,
    un 10,7 MB fails kļūst par ~0,2 MB),
  - katru gredzenu saglabā kā [lat0, lon0, dlat1, dlon1, ...] veselos skaitļos (1e-5 grādi, ~1 m).
Vietas novadu app.js nosaka ar pāra-nepāra likumu pār visiem teritorijas gredzeniem (caurumi, piem.
valstspilsēta novada vidū, tiek ievēroti).
"""
import json, math, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "data", "novadi.json")
TOL = 50.0  # m

# GRS80 / LKS-92 TM
A, F = 6378137.0, 1 / 298.257222101
K0, LON0, FE, FN = 0.9996, math.radians(24.0), 500000.0, -6000000.0
E2 = F * (2 - F)
EP2 = E2 / (1 - E2)
E1 = (1 - math.sqrt(1 - E2)) / (1 + math.sqrt(1 - E2))


def tm_inverse(x, y):
    m = (y - FN) / K0
    mu = m / (A * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256))
    p1 = (mu + (3 * E1 / 2 - 27 * E1 ** 3 / 32) * math.sin(2 * mu) + (21 * E1 ** 2 / 16 - 55 * E1 ** 4 / 32) * math.sin(4 * mu)
          + (151 * E1 ** 3 / 96) * math.sin(6 * mu) + (1097 * E1 ** 4 / 512) * math.sin(8 * mu))
    c1, t1 = EP2 * math.cos(p1) ** 2, math.tan(p1) ** 2
    n1 = A / math.sqrt(1 - E2 * math.sin(p1) ** 2)
    r1 = A * (1 - E2) / (1 - E2 * math.sin(p1) ** 2) ** 1.5
    d = (x - FE) / (n1 * K0)
    lat = p1 - (n1 * math.tan(p1) / r1) * (d ** 2 / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * EP2) * d ** 4 / 24
                                           + (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * EP2 - 3 * c1 ** 2) * d ** 6 / 720)
    lon = LON0 + (d - (1 + 2 * t1 + c1) * d ** 3 / 6 + (5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * EP2 + 24 * t1 ** 2) * d ** 5 / 120) / math.cos(p1)
    return math.degrees(lat), math.degrees(lon)


def simplify(pts, tol):
    """Duglass–Pekers projektētās koordinātēs (metros), bez rekursijas."""
    if len(pts) < 4:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        (x1, y1), (x2, y2) = pts[i], pts[j]
        dx, dy = x2 - x1, y2 - y1
        L = math.hypot(dx, dy) or 1e-9
        best, bk = -1.0, -1
        for k in range(i + 1, j):
            x, y = pts[k]
            dd = abs(dy * (x - x1) - dx * (y - y1)) / L if (dx or dy) else math.hypot(x - x1, y - y1)
            if dd > best:
                best, bk = dd, k
        if best > tol:
            keep[bk] = True
            stack += [(i, bk), (bk, j)]
    return [p for p, k in zip(pts, keep) if k]


def main(src):
    g = json.load(open(src, encoding="utf-8"))
    crs = (g.get("crs") or {}).get("properties", {}).get("name", "")
    if "3059" not in crs:
        sys.exit("gaidīta koordinātu sistēma EPSG:3059, failā: %r" % crs)
    items, nin, nout = [], 0, 0
    for f in g["features"]:
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        rings = []
        for poly in polys:
            for ring in poly:
                nin += len(ring)
                s = simplify([tuple(p[:2]) for p in ring], TOL)
                if len(s) < 4:
                    continue
                enc, pl, pn = [], 0, 0
                for x, y in s:
                    la, lo = tm_inverse(x, y)
                    a, b = round(la * 1e5), round(lo * 1e5)
                    enc += [a - pl, b - pn]
                    pl, pn = a, b
                rings.append(enc)
                nout += len(s)
        items.append({"n": f["properties"]["nosaukums"], "c": f["properties"]["atrib"], "r": rings})
    out = {"source": "https://data.gov.lv/dati/dataset/atr", "file": os.path.basename(src), "licence": "CC0-1.0",
           "tolerance_m": TOL, "items": items}
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    print("%d teritorijas, %d → %d punkti, %s: %d B" % (len(items), nin, nout, OUT, os.path.getsize(OUT)))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
