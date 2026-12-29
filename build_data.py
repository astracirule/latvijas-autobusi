"""Sagatavo datus mājas lapai no data.gov.lv GTFS datu kopām (abām CC0, publicē ATD):
"Autobusu kustības saraksts starppilsētu un vietējās nozīmes maršrutos" un
"Vilcienu kustības saraksts iekšzemes dzelzceļa maršrutos" (Vivi).

Lietošana:
    python build_data.py --download          # lejupielādē svaigus datus uz ./gtfs (vilcieni — ./gtfs/vivi) un ģenerē ./data
    python build_data.py --gtfs CEĻŠ         # izmanto jau lejupielādētus failus (bez CEĻŠ/vivi — tikai autobusi)

Rezultāts: data/network.json (maršrutēšanai), data/fares.json (biļešu cenas) un data/stats.json (statistikai).
"""
import argparse, base64, csv, datetime as dt, io, json, math, os, re, shutil, statistics, sys, urllib.request, zipfile
from collections import Counter, defaultdict

DATASET = "autobusu-kustibas-saraksts-starppilsetu-un-vietejas-nozimes-marsrutos"
RAIL_DATASET = "iekszemes-dzelzcela-vilcienu-kustibas-saraksts-gtfs-formata"
API = "https://data.gov.lv/dati/api/3/action/package_show?id="
FILES = ["agency", "calendar", "calendar_dates", "routes", "stops", "stop_times", "trips",
         "fare_attributes", "fare_rules"]
HERE = os.path.dirname(os.path.abspath(__file__))
# Vilcienu datu ID iegūst šo prefiksu, lai tie nesakristu ar autobusu datu ID (abās kopās ir, piem., pietura "201")
RAIL_PREFIX = "v:"
RAIL_RENAME = {"Rīga": "Rīgas pasažieru stacija"}


def full_name(n):
    """Saīsinājumus SAO un AO pieturu un maršrutu nosaukumos raksta kā „autoosta”. Tas pats ir app.js fullName()."""
    return re.sub(r"\bS?AO\b", "autoosta", re.sub(r"\b(pie \w+) S?AO\b", r"\1 autoostas", n))
ID_FIELDS = ("agency_id", "route_id", "service_id", "trip_id", "stop_id", "zone_id", "fare_id",
             "origin_id", "destination_id", "contains_id", "parent_station")


def https_open(target, timeout=300):
    """urlopen tikai https adresēm: lejupielāžu adreses daļēji nāk no data.gov.lv API atbildes, un urlopen
    citādi atvērtu arī file:// u. c. shēmas (bandit B310)."""
    url = target.full_url if isinstance(target, urllib.request.Request) else target
    if not url.lower().startswith("https://"):
        raise ValueError(f"atļautas tikai https adreses, saņemts: {url}")
    # shēma pārbaudīta augstāk
    return urllib.request.urlopen(target, timeout=timeout)  # nosec B310


def download(dest):
    os.makedirs(dest, exist_ok=True)
    meta = json.load(https_open(API + DATASET))["result"]
    for r in meta["resources"]:
        name = r["name"].replace(".csv", "")
        if name in FILES:
            print("  lejupielādē", r["name"], file=sys.stderr)
            with https_open(r["url"]) as src, open(os.path.join(dest, name + ".csv"), "wb") as f:
                shutil.copyfileobj(src, f)
    # vilcieni: viens GTFS zip (vivi.lv); vajadzīgos .txt failus izpako uz dest/vivi
    rail = json.load(https_open(API + RAIL_DATASET))["result"]
    url = next(r["url"] for r in rail["resources"] if r["url"].lower().endswith(".zip"))
    print("  lejupielādē", url, file=sys.stderr)
    # vivi.lv atbild 403 Python noklusējuma User-Agent, tāpēc vispārīgs nosaukums
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; gtfs-build)"})
    z = zipfile.ZipFile(io.BytesIO(https_open(req, timeout=120).read()))
    vdir = os.path.join(dest, "vivi")
    os.makedirs(vdir, exist_ok=True)
    for name in FILES:
        if name + ".txt" in z.namelist():
            with open(os.path.join(vdir, name + ".txt"), "wb") as f:
                f.write(z.read(name + ".txt"))
    return meta.get("metadata_modified", ""), rail.get("metadata_modified", "")


def rows(gtfs, name):
    for ext in (".csv", ".txt"):
        path = os.path.join(gtfs, name + ext)
        if os.path.exists(path):
            break
    else:
        return
    with open(path, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            yield {k.strip(): (v or "").strip() for k, v in r.items()}


def sources(gtfs):
    """[(mape, ID prefikss)]: autobusi bez prefiksa (izvade bez vilcieniem nemainās), vilcieni — ja ir gtfs/vivi."""
    out = [(gtfs, "")]
    if os.path.isdir(os.path.join(gtfs, "vivi")):
        out.append((os.path.join(gtfs, "vivi"), RAIL_PREFIX))
    return out


def rows_all(srcs, name):
    for d, p in srcs:
        # GTFS ļauj routes.txt bez agency_id, ja pārvadātājs ir viens (tā ir Vivi datos)
        only_agency = next(rows(d, "agency"), {}).get("agency_id", "") if name == "routes" else ""
        for r in rows(d, name):
            if name == "routes" and not r.get("agency_id"):
                r["agency_id"] = only_agency
            if p:
                for k in ID_FIELDS:
                    if r.get(k):
                        r[k] = p + r[k]
            yield r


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
    modified, rail_modified = download(a.gtfs) if a.download else ("", "")
    # brīdis, kad dati lejupielādēti un sagatavoti (UTC) — lapā "dati atjaunoti pirms …"
    built_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    G = a.gtfs
    SRC = sources(G)
    print("  avoti:", ", ".join(d for d, _ in SRC), file=sys.stderr)
    start = dt.date.fromisoformat(a.start) if a.start else dt.date.today() - dt.timedelta(days=1)

    # ---------- kalendārs ----------
    cal = {r["service_id"]: r for r in rows_all(SRC, "calendar")}
    exc = defaultdict(list)
    for r in rows_all(SRC, "calendar_dates"):
        exc[r["service_id"]].append((d8(r["date"]), r["exception_type"]))
    # Periods beidzas, kad beidzas īsākais no avotiem (autobusi/vilcieni): citādi pēdējās dienās būtu tikai vilcieni,
    # un gan plānotājs, gan statistika (piem., Jāņos "100 % mazāk autobusu") rādītu nepilnus datus.
    def src_of(sid):
        return next((p for _, p in SRC if p and sid.startswith(p)), "")
    last_by = {}
    for sid, r in cal.items():
        last_by[src_of(sid)] = max(last_by.get(src_of(sid), dt.date.min), d8(r["end_date"]))
    for sid, v in exc.items():
        for d, _ in v:
            last_by[src_of(sid)] = max(last_by.get(src_of(sid), dt.date.min), d)
    last = min(last_by.values())
    if len(last_by) > 1:
        print("  saraksti beidzas:", ", ".join(f"{p or 'autobusi'} {d}" for p, d in last_by.items()), file=sys.stderr)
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
    agencies = {r["agency_id"]: r["agency_name"].replace("''", '"') for r in rows_all(SRC, "agency")}
    routes = {r["route_id"]: dict(r, route_long_name=full_name(r["route_long_name"])) for r in rows_all(SRC, "routes")}

    # ---------- reisi un pieturu laiki ----------
    st = defaultdict(list)
    for r in rows_all(SRC, "stop_times"):
        st[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], tmin(r["arrival_time"]), tmin(r["departure_time"])))
    stops_raw = {r["stop_id"]: r for r in rows_all(SRC, "stops")}

    trips = []
    for r in rows_all(SRC, "trips"):
        seq = sorted(st.get(r["trip_id"], []))
        seq = [x for x in seq if x[1] in stops_raw]
        # Vivi datos daudzos reisos katra stacija ierakstīta divreiz pēc kārtas — apvieno (pienāk pirmajā, atiet pēdējā)
        dd = []
        for x in seq:
            if dd and dd[-1][1] == x[1]:
                dd[-1] = (dd[-1][0], x[1], dd[-1][2], x[3])
            else:
                dd.append(x)
        seq = dd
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
    sname = [full_name(stops_raw[s]["stop_name"].strip()) for s in used]

    # Dzelzceļa stacijas nosaukums, lai meklēšanā tā sakristu ar autobusu pieturām tās pašas vietas:
    # 1) ja līdz 400 m ir autobusu pietura "<tā pati vieta> stacija" (Ogre -> "Ogres stacija"), stacija saucas tāpat
    #    un zemāk apvienojas ar to vienā vietā (pārsēšanās vilciens–autobuss vienā izvēlē);
    # 2) citādi, ja tāda paša nosaukuma autobusu pietura ir tikai tālāk par 1,5 km (stacija "Aglona" 9 km no
    #    Aglonas), pievieno " (stacija)", lai tās neizskatītos pēc vienas vietas.
    rail_stops = sorted({sidx[x[1]] for t in trips if routes[t["route"]]["route_type"] == "2" for x in t["seq"]})
    bus_byname, bus_st = defaultdict(list), []
    for i, n in enumerate(sname):
        if i not in rail_stops:
            bus_byname[n.lower()].append(i)
            if n.lower().endswith(" stacija"):
                bus_st.append(i)
    for i in rail_stops:
        stem = sname[i][:4].casefold()
        st_near = sorted((hav(coord[i], coord[j]), sname[j]) for j in bus_st
                         if sname[j].split()[0][:4].casefold() == stem and hav(coord[i], coord[j]) <= 0.4)
        near = [hav(coord[i], coord[j]) for j in bus_byname.get(sname[i].lower(), [])]
        if st_near:
            sname[i] = st_near[0][1]
        elif near and min(near) > 1.5:
            sname[i] += " (stacija)"
        # Vivi galvenā stacija saucas tikai "Rīga" — izskatās pēc pilsētas, nevis stacijas
        sname[i] = RAIL_RENAME.get(sname[i], sname[i])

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

    trip_km, trip_dur, trip_wk = [], [], []
    weekly_deps = [0] * len(used)  # atiešanas tipiskā nedēļā katrā pieturā (network.json stops.wk)
    for t in trips:
        seq = t["seq"]
        trip_km.append(sum(hav(coord[sidx[seq[k][1]]], coord[sidx[seq[k + 1][1]]]) for k in range(len(seq) - 1)))
        trip_dur.append(seq[-1][2] - seq[0][3])
        nwk = sum(1 for i in week if t["bits"][i])
        trip_wk.append(nwk)
        for x in seq[:-1]:
            weekly_deps[sidx[x[1]]] += nwk

    def route_label(rid):
        r = routes[rid]
        return f'{r["route_short_name"]} {r["route_long_name"]}'.strip()

    def hints(idx):
        """vietas apraksts: biežākais maršruts, kas to apkalpo (tikai starp reisiem idx)"""
        place_routes = defaultdict(Counter)
        for j in idx:
            for x in trips[j]["seq"]:
                place_routes[place_of[sidx[x[1]]]][routes[trips[j]["route"]]["route_long_name"]] += 1
        return {p: c.most_common(1)[0][0] for p, c in place_routes.items()}

    hint_all = hints(range(len(trips)))
    place_hint = [hint_all.get(p, "") for p in range(len(places))]

    # ---------- biļešu cenas (pilna maršruta reiss) ----------
    # visu pieturu pāru cenas katram maršrutam (centos)
    zone2stop = {}
    for sid in used:
        zone2stop.setdefault(stops_raw[sid].get("zone_id") or sid, sid)
    fare_cents = {fa["fare_id"]: round(float(fa["price"]) * 100) for fa in rows_all(SRC, "fare_attributes")}
    # Vilcienu cenas ir starp stacijām bez route_id: tās attiecas uz katru maršrutu, kas kursē caur abām stacijām
    stop_routes = defaultdict(set)
    for t in trips:
        for x in t["seq"]:
            stop_routes[sidx[x[1]]].add(t["route"])
    by_route = defaultdict(dict)
    if fare_cents:
        for fr in rows_all(SRC, "fare_rules"):
            r = fr["route_id"]
            # 0,00 € datu kopā nozīmē "cena nav norādīta" (komercreisi ar K numuru), nevis bezmaksas braucienu
            if (not r or r in ridx) and fare_cents.get(fr["fare_id"], 0) > 0:
                o, d_ = zone2stop.get(fr["origin_id"]), zone2stop.get(fr["destination_id"])
                if o and d_:
                    so, sd = sidx[o], sidx[d_]
                    for rr in ([r] if r else sorted(stop_routes[so] & stop_routes[sd])):
                        by_route[rr][(so, sd)] = fare_cents[fr["fare_id"]]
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

    # ---------- statistika: visiem reisiem un atsevišķi autobusiem un vilcieniem ----------
    bins = [(0, 0, "0 (tikai citās nedēļās)"), (1, 2, "1–2"), (3, 7, "3–7"), (8, 20, "8–20"), (21, 50, "21–50"),
            (51, 150, "51–150"), (151, 500, "151–500"), (501, 10**9, "vairāk par 500")]

    def stats_for(idx):
        idx = list(idx)
        per_day = [0] * ndays
        hours = {"Darbadiena": [0] * 24, "Sestdiena": [0] * 24, "Svētdiena": [0] * 24}
        ag = defaultdict(lambda: {"routes": set(), "trips": 0, "km": 0.0, "stops": set()})
        wdeps = [0] * len(used)
        mstops, mroutes = set(), []
        for j in idx:
            t, nwk = trips[j], trip_wk[j]
            seq = t["seq"]
            for i, b in enumerate(t["bits"]):
                if b:
                    per_day[i] += 1
            g = ag[routes[t["route"]]["agency_id"]]
            g["routes"].add(t["route"])
            g["trips"] += nwk
            g["km"] += trip_km[j] * nwk
            g["stops"].update(sidx[x[1]] for x in seq)
            mstops.update(sidx[x[1]] for x in seq)
            if t["route"] not in mroutes:
                mroutes.append(t["route"])
            for x in seq[:-1]:
                wdeps[sidx[x[1]]] += nwk
            for i in week:
                if t["bits"][i]:
                    wdn = days[i].weekday()
                    key = "Darbadiena" if wdn == 2 else "Sestdiena" if wdn == 5 else "Svētdiena" if wdn == 6 else None
                    if key:
                        hours[key][(seq[0][3] // 60) % 24] += 1
        mplaces = sorted({place_of[x] for x in mstops})
        pdeps = {p: sum(wdeps[i] for i in places[p]) for p in mplaces}
        hint = hints(idx)
        top = sorted(mplaces, key=lambda p: -pdeps[p])[:15]
        rare = sorted([p for p in mplaces if 1 <= pdeps[p] <= 2], key=lambda p: sname[places[p][0]])
        seen, long_dur = set(), []
        for i in sorted(idx, key=lambda i: -trip_dur[i]):
            rl = trips[i]["route"]
            if rl in seen:
                continue
            seen.add(rl)
            long_dur.append({"route": route_label(rl), "min": trip_dur[i], "km": round(trip_km[i]), "stops": len(trips[i]["seq"])})
            if len(long_dur) == 10:
                break
        seen, most_stops = set(), []
        for i in sorted(idx, key=lambda i: -len(trips[i]["seq"])):
            rl = trips[i]["route"]
            if rl in seen:
                continue
            seen.add(rl)
            most_stops.append({"route": route_label(rl), "stops": len(trips[i]["seq"]), "min": trip_dur[i]})
            if len(most_stops) == 10:
                break
        rep = {}  # garākais reiss katrā maršrutā: pilna maršruta cena
        for i in idx:
            r = trips[i]["route"]
            if r not in rep or len(trips[i]["seq"]) > len(trips[rep[r]]["seq"]):
                rep[r] = i
        fares = []
        for r, i in rep.items():
            seq = trips[i]["seq"]
            c = by_route.get(r, {}).get((sidx[seq[0][1]], sidx[seq[-1][1]]))
            if c is not None and trip_km[i] >= 2:
                fares.append({"route": route_label(r), "eur": c / 100, "km": round(trip_km[i], 1),
                              "agency": agencies.get(routes[r]["agency_id"], "")})
        wk_trips = sum(trip_wk[j] for j in idx)
        wk_km = sum(trip_km[j] * trip_wk[j] for j in idx)
        wk_min = sum(trip_dur[j] * trip_wk[j] for j in idx)
        return {
            "counts": {"agencies": len(ag), "routes": len(mroutes), "trips": len(idx), "stops": len(mstops),
                       "places": len(mplaces), "stopTimes": sum(len(trips[j]["seq"]) for j in idx),
                       "rail": sum(1 for r in mroutes if routes[r]["route_type"] == "2")},
            "week_totals": {"trips": wk_trips, "km": round(wk_km), "hours": round(wk_min / 60),
                            "speed": round(wk_km / (wk_min / 60), 1) if wk_min else 0},
            "per_day": per_day, "hours": hours,
            "agencies": sorted([{"name": agencies.get(k, k), "routes": len(v["routes"]), "trips": v["trips"],
                                 "km": round(v["km"]), "stops": len(v["stops"])} for k, v in ag.items()],
                               key=lambda x: -x["trips"]),
            "dist": [{"label": l, "n": sum(1 for v in pdeps.values() if lo <= v <= hi)} for lo, hi, l in bins],
            "top_places": [{"name": sname[places[p][0]], "deps": pdeps[p], "stops": sum(1 for i in places[p] if i in mstops)} for p in top],
            "rare": [{"name": sname[places[p][0]], "hint": hint.get(p, ""), "deps": pdeps[p]} for p in rare],
            "longest": long_dur, "most_stops": most_stops,
            "median_km": round(statistics.median(trip_km[j] for j in idx), 1),
            "median_min": statistics.median(trip_dur[j] for j in idx),
            "fares": fares,
        }

    rail_idx = [j for j, t in enumerate(trips) if routes[t["route"]]["route_type"] == "2"]
    bus_idx = [j for j, t in enumerate(trips) if routes[t["route"]]["route_type"] != "2"]
    stats = {
        "source": "https://data.gov.lv/dati/lv/dataset/" + DATASET,
        "rail_source": "https://data.gov.lv/dati/lv/dataset/" + RAIL_DATASET if len(SRC) > 1 else "",
        "modified": modified, "rail_modified": rail_modified, "built": dt.date.today().isoformat(), "built_at": built_at,
        "start": start.isoformat(), "days": ndays, "week": wk.isoformat(),
        "holidays": {(d - start).days: n for d, n in hol.items() if 0 <= (d - start).days < ndays},
        **stats_for(range(len(trips))),
    }
    # atsevišķi autobusi un vilcieni (vilcieni = route_type 2: Vivi un bānītis); statistikas lapā pārslēdzams
    if rail_idx and bus_idx:
        stats["modes"] = {"bus": stats_for(bus_idx), "rail": stats_for(rail_idx)}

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
        "v": 2, "start": start.isoformat(), "days": ndays, "built": built_at,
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
          f"tipiskā nedēļa {wk}, cenas {len(stats["fares"])}", file=sys.stderr)


if __name__ == "__main__":
    main()
