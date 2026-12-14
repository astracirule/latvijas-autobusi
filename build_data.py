"""Sagatavo datus mājas lapai no data.gov.lv GTFS datu kopas
"Autobusu kustības saraksts starppilsētu un vietējās nozīmes maršrutos".

Lietošana:
    python build_data.py --download          # lejupielādē svaigus datus uz ./gtfs un ģenerē ./data
    python build_data.py --gtfs CEĻŠ         # izmanto jau lejupielādētus CSV failus

Rezultāts: data/network.json (maršrutēšanai), data/fares.json (biļešu cenas) un data/stats.json (statistikai).
"""
import argparse, base64, csv, datetime as dt, json, math, os, statistics, sys, urllib.request
from collections import Counter, defaultdict

DATASET = "autobusu-kustibas-saraksts-starppilsetu-un-vietejas-nozimes-marsrutos"
API = "https://data.gov.lv/dati/api/3/action/package_show?id=" + DATASET
FILES = ["agency", "calendar", "calendar_dates", "routes", "stops", "stop_times", "trips",
         "fare_attributes", "fare_rules"]
HERE = os.path.dirname(os.path.abspath(__file__))


def download(dest):
    os.makedirs(dest, exist_ok=True)
    meta = json.load(urllib.request.urlopen(API))["result"]
    for r in meta["resources"]:
        name = r["name"].replace(".csv", "")
        if name in FILES:
            print("  lejupielādē", r["name"], file=sys.stderr)
            urllib.request.urlretrieve(r["url"], os.path.join(dest, name + ".csv"))
    return meta.get("metadata_modified", "")


def rows(gtfs, name):
    with open(os.path.join(gtfs, name + ".csv"), encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            yield {k.strip(): (v or "").strip() for k, v in r.items()}


def d8(s):
    return dt.date(int(s[:4]), int(s[4:6]), int(s[6:8]))


def tmin(s):
    h, m, *_ = s.split(":")
    return int(h) * 60 + int(m)


def hav(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    x = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(x))


def easter(y):
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    mo = (h + l - 7 * m + 114) // 31
    return dt.date(y, mo, (h + l - 7 * m + 114) % 31 + 1)


def lv_holidays(years):
    out = {}
    for y in years:
        for md, n in [("01-01", "Jaungada diena"), ("05-01", "Darba svētki"), ("05-04", "Neatkarības atjaunošanas diena"),
                      ("06-23", "Līgo diena"), ("06-24", "Jāņu diena"), ("11-18", "Proklamēšanas diena"),
                      ("12-24", "Ziemassvētku vakars"), ("12-25", "Ziemassvētki"), ("12-26", "Otrie Ziemassvētki"),
                      ("12-31", "Vecgada vakars")]:
            out[dt.date.fromisoformat(f"{y}-{md}")] = n
        e = easter(y)
        out[e - dt.timedelta(days=2)] = "Lielā Piektdiena"
        out[e] = "Lieldienas"
        out[e + dt.timedelta(days=1)] = "Otrās Lieldienas"
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gtfs", default=os.path.join(HERE, "gtfs"))
    ap.add_argument("--out", default=os.path.join(HERE, "data"))
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--start", help="pirmā diena YYYY-MM-DD (noklusēti: vakardiena)")
    ap.add_argument("--days", type=int, default=200)
    a = ap.parse_args()
    modified = download(a.gtfs) if a.download else ""
    G = a.gtfs
    start = dt.date.fromisoformat(a.start) if a.start else dt.date.today() - dt.timedelta(days=1)

    # ---------- kalendārs ----------
    cal = {r["service_id"]: r for r in rows(G, "calendar")}
    exc = defaultdict(list)
    for r in rows(G, "calendar_dates"):
        exc[r["service_id"]].append((d8(r["date"]), r["exception_type"]))
    last = max([d8(r["end_date"]) for r in cal.values()] + [d for v in exc.values() for d, _ in v])
    ndays = min(a.days, (last - start).days + 1)
    days = [start + dt.timedelta(days=i) for i in range(ndays)]
    wd = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

    def raw_active(sid):
        bits = [False] * ndays
        c = cal.get(sid)
        if c:
            s, e = d8(c["start_date"]), d8(c["end_date"])
            for i, d in enumerate(days):
                bits[i] = s <= d <= e and c[wd[d.weekday()]] == "1"
        for d, t in exc.get(sid, []):
            i = (d - start).days
            if 0 <= i < ndays:
                bits[i] = t == "1"
        return bits

    # Pirmās dienas pirms datu kopas faktiskā sākuma (piem., vakardiena, kad jaunais fails sākas šodien) ir gandrīz tukšas.
    # Tām ņem to pašu nedēļas dienu no nākamās nedēļas, lai "ierasties līdz" atrastu arī iepriekšējās dienas vakara reisus.
    raw = {sid: raw_active(sid) for sid in set(cal) | set(exc)}
    cnt = [sum(b[i] for b in raw.values()) for i in range(ndays)]
    fill_before = 0
    while fill_before < min(7, ndays - 7) and cnt[fill_before] < 0.2 * max(cnt[fill_before:fill_before + 14]):
        fill_before += 1

    def active(sid):
        bits = list(raw[sid]) if sid in raw else [False] * ndays
        for i in range(fill_before):
            bits[i] = bits[i + 7]
        return bits

    # ---------- maršruti, pārvadātāji ----------
    agencies = {r["agency_id"]: r["agency_name"].replace("''", '"') for r in rows(G, "agency")}
    routes = {r["route_id"]: r for r in rows(G, "routes")}

    # ---------- reisi un pieturu laiki ----------
    st = defaultdict(list)
    for r in rows(G, "stop_times"):
        st[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], tmin(r["arrival_time"]), tmin(r["departure_time"])))
    stops_raw = {r["stop_id"]: r for r in rows(G, "stops")}

    trips = []
    for r in rows(G, "trips"):
        seq = sorted(st.get(r["trip_id"], []))
        seq = [x for x in seq if x[1] in stops_raw]
        if len(seq) < 2 or r["route_id"] not in routes:
            continue
        bits = active(r["service_id"])
        if not any(bits):
            continue
        trips.append({"id": r["trip_id"], "route": r["route_id"], "bits": bits, "seq": seq})
    print(f"  aktīvi reisi: {len(trips)}", file=sys.stderr)

    used = sorted({x[1] for t in trips for x in t["seq"]}, key=lambda s: (stops_raw[s]["stop_name"], s))
    sidx = {s: i for i, s in enumerate(used)}
    coord = [(float(stops_raw[s]["stop_lat"]), float(stops_raw[s]["stop_lon"])) for s in used]
    sname = [stops_raw[s]["stop_name"].strip() for s in used]

    # ---------- vietas: vienāda nosaukuma pieturas līdz 1,5 km ----------
    parent = list(range(len(used)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    byname = defaultdict(list)
    for i, n in enumerate(sname):
        byname[n.lower()].append(i)
    for ids in byname.values():
        for x in range(len(ids)):
            for y in range(x + 1, len(ids)):
                if hav(coord[ids[x]], coord[ids[y]]) <= 1.5:
                    parent[find(ids[x])] = find(ids[y])
    groups = defaultdict(list)
    for i in range(len(used)):
        groups[find(i)].append(i)
    places = list(groups.values())
    place_of = [0] * len(used)
    for p, ids in enumerate(places):
        for i in ids:
            place_of[i] = p

    # ---------- maršrutu un kalendāru indeksi ----------
    rlist = sorted({t["route"] for t in trips})
    ridx = {r: i for i, r in enumerate(rlist)}
    alist = sorted({routes[r]["agency_id"] for r in rlist}, key=lambda x: agencies.get(x, x))
    aidx = {x: i for i, x in enumerate(alist)}
    masks, midx = [], {}
    out_trips = []
    for t in trips:
        h = "".join("1" if b else "0" for b in t["bits"])
        hx = format(int(h[::-1], 2), "x")  # bits[i] = (mask >> i) & 1
        if hx not in midx:
            midx[hx] = len(masks)
            masks.append(hx)
        seq = t["seq"]
        s = [sidx[x[1]] for x in seq]
        dep0 = seq[0][3]
        deltas, dwell = [], []
        prev = dep0
        for k, x in enumerate(seq[1:], 1):
            deltas.append(x[3] - prev)
            prev = x[3]
            if x[3] != x[2]:
                dwell += [k, x[3] - x[2]]
        rec = [ridx[t["route"]], midx[hx], dep0, s, deltas]
        if dwell:
            rec.append(dwell)
        out_trips.append(rec)

    # ---------- statistika ----------
    hol = lv_holidays({d.year for d in days})
    # tipiska nedēļa: pirmā pilnā P–Sv nedēļa bez svētku dienām, sākot vismaz 3 dienas pēc sākuma
    def quiet(x):  # nav svētku diena un nav Ziemassvētku–Jaungada brīvdienu periodā
        return x not in hol and not (x.month == 12 and x.day >= 20) and not (x.month == 1 and x.day <= 4)

    wk = None
    d = start + dt.timedelta(days=3)
    while d + dt.timedelta(days=6) <= days[-1]:
        if d.weekday() == 0 and all(quiet(d + dt.timedelta(days=k)) for k in range(7)):
            wk = d
            break
        d += dt.timedelta(days=1)
    wk = wk or start
    wki = (wk - start).days
    week = range(wki, min(wki + 7, ndays))

    trip_km, trip_dur = [], []
    weekly_deps = [0] * len(used)
    per_day = [0] * ndays
    hours = {"Darbadiena": [0] * 24, "Sestdiena": [0] * 24, "Svētdiena": [0] * 24}
    ag = defaultdict(lambda: {"routes": set(), "trips": 0, "km": 0.0, "stops": set()})
    trips_per_route_week = Counter()
    for t, rec in zip(trips, out_trips):
        seq = t["seq"]
        km = sum(hav(coord[sidx[seq[k][1]]], coord[sidx[seq[k + 1][1]]]) for k in range(len(seq) - 1))
        dur = seq[-1][2] - seq[0][3]
        trip_km.append(km)
        trip_dur.append(dur)
        for i, b in enumerate(t["bits"]):
            if b:
                per_day[i] += 1
        nwk = sum(1 for i in week if t["bits"][i])
        trips_per_route_week[t["route"]] += nwk
        a_ = routes[t["route"]]["agency_id"]
        g = ag[a_]
        g["routes"].add(t["route"])
        g["trips"] += nwk
        g["km"] += km * nwk
        g["stops"].update(sidx[x[1]] for x in seq)
        for x in seq[:-1]:
            weekly_deps[sidx[x[1]]] += nwk
        for i in week:
            if t["bits"][i]:
                wdn = days[i].weekday()
                key = "Darbadiena" if wdn == 2 else "Sestdiena" if wdn == 5 else "Svētdiena" if wdn == 6 else None
                if key:
                    hours[key][(seq[0][3] // 60) % 24] += 1

    place_deps = [sum(weekly_deps[i] for i in p) for p in places]

    def route_label(rid):
        r = routes[rid]
        return f'{r["route_short_name"]} {r["route_long_name"]}'.strip()

    # vietas apraksts: biežākais maršruts, kas to apkalpo
    place_routes = defaultdict(Counter)
    for t in trips:
        for x in t["seq"]:
            place_routes[place_of[sidx[x[1]]]][routes[t["route"]]["route_long_name"]] += 1
    place_hint = [place_routes[p].most_common(1)[0][0] if place_routes[p] else "" for p in range(len(places))]

    # nedēļas izkliede pa vietām
    bins = [(0, 0, "0 (tikai citās nedēļās)"), (1, 2, "1–2"), (3, 7, "3–7"), (8, 20, "8–20"), (21, 50, "21–50"),
            (51, 150, "51–150"), (151, 500, "151–500"), (501, 10**9, "vairāk par 500")]
    dist = [{"label": l, "n": sum(1 for v in place_deps if lo <= v <= hi)} for lo, hi, l in bins]

    top_places = sorted(range(len(places)), key=lambda p: -place_deps[p])[:15]
    rare = sorted([p for p in range(len(places)) if 1 <= place_deps[p] <= 2], key=lambda p: sname[places[p][0]])

    longest = sorted(range(len(trips)), key=lambda i: -trip_dur[i])
    seen, long_dur = set(), []
    for i in longest:
        rl = trips[i]["route"]
        if rl in seen:
            continue
        seen.add(rl)
        long_dur.append({"route": route_label(rl), "min": trip_dur[i], "km": round(trip_km[i]), "stops": len(trips[i]["seq"])})
        if len(long_dur) == 10:
            break
    seen, most_stops = set(), []
    for i in sorted(range(len(trips)), key=lambda i: -len(trips[i]["seq"])):
        rl = trips[i]["route"]
        if rl in seen:
            continue
        seen.add(rl)
        most_stops.append({"route": route_label(rl), "stops": len(trips[i]["seq"]), "min": trip_dur[i]})
        if len(most_stops) == 10:
            break

    # ---------- biļešu cenas (pilna maršruta reiss) ----------
    rep = {}
    for i, t in enumerate(trips):
        r = t["route"]
        if r not in rep or len(t["seq"]) > len(trips[rep[r]]["seq"]):
            rep[r] = i
    # visu pieturu pāru cenas katram maršrutam (centos)
    zone2stop = {}
    for sid in used:
        zone2stop.setdefault(stops_raw[sid].get("zone_id") or sid, sid)
    fare_cents = {}
    if os.path.exists(os.path.join(G, "fare_rules.csv")):
        fare_cents = {fa["fare_id"]: round(float(fa["price"]) * 100) for fa in rows(G, "fare_attributes")}
    by_route = defaultdict(dict)
    if fare_cents:
        for fr in rows(G, "fare_rules"):
            r = fr["route_id"]
            # 0,00 € datu kopā nozīmē "cena nav norādīta" (komercreisi ar K numuru), nevis bezmaksas braucienu
            if r in ridx and fare_cents.get(fr["fare_id"], 0) > 0:
                o, d_ = zone2stop.get(fr["origin_id"]), zone2stop.get(fr["destination_id"])
                if o and d_:
                    by_route[r][(sidx[o], sidx[d_])] = fare_cents[fr["fare_id"]]
    palette = sorted({c for d in by_route.values() for c in d.values()})
    if len(palette) > 255:
        sys.exit("Pārāk daudz dažādu cenu vienbaita kodējumam")
    pidx = {c: i for i, c in enumerate(palette)}
    blob, fare_routes = bytearray(), []
    for r in rlist:
        d = by_route.get(r)
        if not d:
            fare_routes.append(None)
            continue
        zs = sorted({x for k in d for x in k})
        zi = {x: i for i, x in enumerate(zs)}
        n = len(zs)
        m = bytearray([255]) * (n * n)
        for (o, d_), c in d.items():
            m[zi[o] * n + zi[d_]] = pidx[c]
        fare_routes.append([zs, len(blob)])
        blob += m
    fares_json = {"pal": palette, "routes": fare_routes, "data": base64.b64encode(bytes(blob)).decode("ascii")}

    fares = []
    for r, i in rep.items():
        seq = trips[i]["seq"]
        c = by_route.get(r, {}).get((sidx[seq[0][1]], sidx[seq[-1][1]]))
        if c is not None and trip_km[i] >= 2:
            fares.append({"route": route_label(r), "eur": c / 100, "km": round(trip_km[i], 1),
                          "agency": agencies.get(routes[r]["agency_id"], "")})

    agency_stats = sorted([{"name": agencies.get(k, k), "routes": len(v["routes"]), "trips": v["trips"],
                            "km": round(v["km"]), "stops": len(v["stops"])} for k, v in ag.items()],
                          key=lambda x: -x["trips"])
    wk_trips = sum(1 for t in trips for i in week if t["bits"][i])
    wk_km = sum(trip_km[j] for j, t in enumerate(trips) for i in week if t["bits"][i])
    wk_min = sum(trip_dur[j] for j, t in enumerate(trips) for i in week if t["bits"][i])
    by_type = Counter(routes[r]["route_type"] for r in rlist)

    stats = {
        "source": "https://data.gov.lv/dati/lv/dataset/" + DATASET,
        "modified": modified, "built": dt.date.today().isoformat(),
        "start": start.isoformat(), "days": ndays, "week": wk.isoformat(),
        "counts": {"agencies": len(ag), "routes": len(rlist), "trips": len(trips), "stops": len(used),
                   "places": len(places), "stopTimes": sum(len(t["seq"]) for t in trips),
                   "rail": by_type.get("2", 0)},
        "week_totals": {"trips": wk_trips, "km": round(wk_km), "hours": round(wk_min / 60),
                        "speed": round(wk_km / (wk_min / 60), 1) if wk_min else 0},
        "per_day": per_day, "holidays": {(d - start).days: n for d, n in hol.items() if 0 <= (d - start).days < ndays},
        "hours": hours, "agencies": agency_stats, "dist": dist,
        "top_places": [{"name": sname[places[p][0]], "deps": place_deps[p], "stops": len(places[p])} for p in top_places],
        "rare": [{"name": sname[places[p][0]], "hint": place_hint[p], "deps": place_deps[p]} for p in rare],
        "longest": long_dur, "most_stops": most_stops,
        "median_km": round(statistics.median(trip_km), 1), "median_min": statistics.median(trip_dur),
        "fares": fares,
    }

    # ---------- kompakts network.json (v: 2; pārlūkā to atpako unpackNetwork engine.js) ----------
    # Reisi sakārtoti pēc maršruta un pieturu secības, pieturas pārnumurētas secībā, kādā tās sastopamas reisos,
    # un pieturu secības un koordinātas glabātas kā starpības: tad blakus esošie dati atkārtojas, un gzip/brotli
    # tos saspiež gandrīz 2× labāk. Pieturu nosaukumi = vietas nosaukums (izņēmumi laukā "nx"),
    # vietu pieturu saraksti izriet no stops.place.
    perm = {}
    for i in sorted(range(len(out_trips)), key=lambda i: (out_trips[i][0], -len(out_trips[i][3]))):
        for s in out_trips[i][3]:
            perm.setdefault(s, len(perm))
    for s in range(len(used)):
        perm.setdefault(s, len(perm))
    inv = [0] * len(used)
    for o, nw in perm.items():
        inv[nw] = o
    torder = sorted(range(len(out_trips)), key=lambda i: (out_trips[i][0], out_trips[i][3], out_trips[i][2]))

    def delta(a):
        return [a[0]] + [a[k] - a[k - 1] for k in range(1, len(a))] if a else []

    pname = [sname[p[0]] for p in places]
    for fr in fare_routes:  # cenu matricas indeksē pēc pozīcijas sarakstā, tāpēc pietiek pārnumurēt pašas pieturas
        if fr:
            fr[0] = [perm[x] for x in fr[0]]
    network = {
        "v": 2, "start": start.isoformat(), "days": ndays,
        "agencies": [agencies.get(x, x) for x in alist],
        "routes": [[routes[r]["route_short_name"], routes[r]["route_long_name"], aidx[routes[r]["agency_id"]],
                    int(routes[r]["route_type"] or 3)] for r in rlist],
        "stops": {"lat": delta([round(coord[o][0] * 1e5) for o in inv]),
                  "lon": delta([round(coord[o][1] * 1e5) for o in inv]),
                  "place": [place_of[o] for o in inv], "wk": [weekly_deps[o] for o in inv],
                  "nx": {nw: sname[o] for nw, o in enumerate(inv) if sname[o] != pname[place_of[o]]}},
        "places": [[pname[i], place_hint[i]] for i in range(len(places))],
        "masks": masks,
        "trips": [out_trips[i][:3] + [delta([perm[s] for s in out_trips[i][3]])] + out_trips[i][4:] for i in torder],
    }
    os.makedirs(a.out, exist_ok=True)
    with open(os.path.join(a.out, "network.json"), "w", encoding="utf-8") as f:
        json.dump(network, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(a.out, "fares.json"), "w", encoding="utf-8") as f:
        json.dump(fares_json, f, separators=(",", ":"))
    with open(os.path.join(a.out, "stats.json"), "w", encoding="utf-8") as f:
        json.dump(stats, f, ensure_ascii=False, separators=(",", ":"))
    if fill_before:
        print(f"  pirmās {fill_before} dienas (pirms datu sākuma) aizpildītas ar nākamās nedēļas sarakstu")
    print(f"  pieturas {len(used)}, vietas {len(places)}, maršruti {len(rlist)}, kalendāri {len(masks)}, "
          f"tipiskā nedēļa {wk}, cenas {len(fares)}", file=sys.stderr)


if __name__ == "__main__":
    main()
