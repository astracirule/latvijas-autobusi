"""Satiksmes apjoms un ātrums uz valsts autoceļiem (pa minūtēm, DATEX II) -> neliels traffic.json lapai.

Avots: Nacionālais piekļuves punkts transportdata.gov.lv (licence CC0):
  - "Satiksmes apjoms un ātrums uz valsts autoceļiem (pa minūtēm)"  -> vides mainīgais NPP_TRAFFIC_KEY
  - "Satiksmes uzskaites iekārtu atrašanās vietas"                  -> vides mainīgais NPP_SITES_KEY
(GitHub Actions: repository secrets.)

Katram mērpunktam: pēdējo 5 min vidējais ātrums (svērts ar transportlīdzekļu skaitu), pēdējās stundas
mediāna, transportlīdzekļi minūtē un pazīme "lēni", ja ātrums būtiski zem šī paša punkta stundas mediānas.

  python traffic_data.py                                  # lejupielādē abas kopas, raksta data/traffic.json
  python traffic_data.py --file live.xml --sites s.xml    # pārveido jau lejupielādētas datnes (pārbaudei)
"""
import argparse, json, os, statistics, sys
# XML drošība: pamatojums road_data.py pie importa
import xml.etree.ElementTree as ET  # nosec B405
from collections import defaultdict
from datetime import datetime, timezone

from road_data import fetch, local

XSI = "{http://www.w3.org/2001/XMLSchema-instance}type"
LAST_MIN = 5        # "tagad" = pēdējās 5 minūtes
MIN_VEH = 3         # mazāk par šo transportlīdzekļu skaitu 5 min laikā -> ātrumu neuzskata par ticamu
SLOW_RATIO = 0.7    # lēni, ja ātrums < 70 % no stundas mediānas ...
SLOW_DROP = 15      # ... un vismaz par 15 km/h zemāks


def first(el, name):
    return next((e.text for e in el.iter() if local(e.tag) == name), None)


def parse_sites(xml_bytes):
    sites = {}
    for s in ET.fromstring(xml_bytes).iter():  # nosec B314
        if local(s.tag) != "measurementSite":
            continue
        la, lo = first(s, "latitude"), first(s, "longitude")
        if s.get("id") and la and lo:
            sites[s.get("id")] = (float(la), float(lo))
    return sites


def parse_measurements(xml_bytes):
    """site -> minūte (ISO, UTC) -> transportlīdzekļa veids -> [skaits minūtē, vidējais ātrums km/h]"""
    data = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: [None, None])))
    root = ET.fromstring(xml_bytes)  # nosec B314
    for sm in root.iter():
        if local(sm.tag) != "siteMeasurements":
            continue
        ref = next((e for e in sm if local(e.tag) == "measurementSiteReference"), None)
        if ref is None or not ref.get("id"):
            continue
        for bd in sm.iter():
            if local(bd.tag) != "basicData":
                continue
            t, vt = first(bd, "startOfPeriod"), first(bd, "vehicleType") or "any"
            if not t:
                continue
            kind = (bd.get(XSI) or "").split(":")[-1]
            try:
                if kind == "TrafficFlow":
                    v = first(bd, "vehicleFlowRate")
                    if v is not None:
                        data[ref.get("id")][t][vt][0] = float(v)
                elif kind == "TrafficSpeed":
                    v = first(bd, "speed")
                    if v is not None:
                        data[ref.get("id")][t][vt][1] = float(v)
            except ValueError:
                pass
    return data, first(root, "publicationTime")


def minute(types):
    """Vienas minūtes transportlīdzekļu skaits un skaitā svērtais vidējais ātrums."""
    n = f = s = 0.0
    for cnt, sp in types.values():
        if cnt:
            n += cnt
            if sp:
                f += cnt
                s += cnt * sp
    return n, f, s


def ts(t):
    return datetime.fromisoformat(t.replace("Z", "+00:00"))


def convert(meas_xml, sites_xml):
    sites = parse_sites(sites_xml)
    data, pub = parse_measurements(meas_xml)
    now = datetime.now(timezone.utc)
    # Minūtes bez transportlīdzekļiem datos netiek publicētas, tāpēc "tagad" logs ir kopīgs visiem punktiem:
    # LAST_MIN minūtes līdz jaunākajai minūtei visā datnē.
    latest = max((ts(t) for m in data.values() for t in m), default=now)
    items = []
    for sid, mins in data.items():
        if sid not in sites:
            continue
        hour, veh, w, sw = [], 0.0, 0.0, 0.0
        for t, types in mins.items():
            n, f, s = minute(types)
            if f:
                hour.append(s / f)
            if (latest - ts(t)).total_seconds() < LAST_MIN * 60:
                veh += n
                w += f
                sw += s
        v5 = sw / w if w else None
        vh = statistics.median(hour) if len(hour) >= 10 else None
        ok = v5 is not None and veh >= MIN_VEH
        slow = bool(ok and vh and v5 < SLOW_RATIO * vh and vh - v5 >= SLOW_DROP)
        la, lo = sites[sid]
        items.append({"id": sid, "la": round(la, 5), "lo": round(lo, 5), "t": max(mins),
                      "v": round(v5) if ok else None, "vh": round(vh) if vh else None,
                      "q": round(veh / LAST_MIN, 1), "slow": slow})
    items.sort(key=lambda i: i["id"])
    return {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "published": pub,
            "measured": latest.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "source": "https://www.transportdata.gov.lv/", "license": "CC0", "items": items}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file")
    ap.add_argument("--sites")
    ap.add_argument("--out", default=os.path.join("data", "traffic.json"))
    a = ap.parse_args()
    if a.file and a.sites:
        with open(a.file, "rb") as f:
            meas = f.read()
        with open(a.sites, "rb") as f:
            sites = f.read()
    else:
        tk, sk = os.environ.get("NPP_TRAFFIC_KEY", "").strip(), os.environ.get("NPP_SITES_KEY", "").strip()
        if not tk or not sk:
            print("::error title=traffic_data::Nav NPP_TRAFFIC_KEY vai NPP_SITES_KEY")
            sys.exit(1)
        sites = fetch(sk)
        meas = fetch(tk)
    data = convert(meas, sites)
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    slow = sum(1 for i in data["items"] if i["slow"])
    print(f"{len(data['items'])} mērpunkti, {slow} lēni, {os.path.getsize(a.out)} B -> {a.out}")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        print(f"::error title=traffic_data::{type(e).__name__}: {str(e)[:300]}")
        raise
