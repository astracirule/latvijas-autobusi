"""Slikts autoceļa stāvoklis (LVC ceļu uzturētāju ziņojumi, DATEX II) -> neliels road.json lapai.

Avots: Nacionālais piekļuves punkts transportdata.gov.lv, datu kopa 212 (licence CC0).
API atslēga no vides mainīgā NPP_ROAD_KEY (GitHub Actions: repository secret).

  python road_data.py                 # lejupielādē ar NPP_ROAD_KEY un raksta data/road.json
  python road_data.py --file x.xml    # pārveido jau lejupielādētu datni (pārbaudei)
  python road_data.py --out road.json
"""
import argparse, json, math, os, sys, time, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

API = "https://www.transportdata.gov.lv/api/v1/get/file/download-file"
XSI = "{http://www.w3.org/2001/XMLSchema-instance}type"
MIN_STEP_M = 200  # punktus, kas tuvāk par šo iepriekšējam, izlaiž (lai fails būtu mazs)


def fetch(key, tries=3):
    """Lejupielādē datu kopas datni; API reizēm īslaicīgi neatbild, tāpēc mēģina vairākas reizes."""
    for i in range(tries):
        req = urllib.request.Request(API, data=b'{"file_id":"1"}', method="POST",
                                     headers={"x-api-key": key, "Content-Type": "application/json", "User-Agent": "road-data-script"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:
            print(f"Mēģinājums {i + 1}/{tries} neizdevās: {e}", file=sys.stderr)
            if i == tries - 1:
                raise
            time.sleep(20 * (i + 1))


def local(tag):
    return tag.rsplit("}", 1)[-1]


def parse_time(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:
        return None


def thin(points):
    """Izlaiž punktus, kas tuvāk par MIN_STEP_M iepriekšējam saglabātajam; pēdējo saglabā vienmēr."""
    out = []
    for la, lo in points:
        if out:
            pla, plo = out[-1]
            d = math.hypot((lo - plo) * 111320 * math.cos(math.radians(la)), (la - pla) * 110570)
            if d < MIN_STEP_M:
                continue
        out.append((la, lo))
    if points and out[-1] != points[-1]:
        out.append(points[-1])
    return out


def convert(xml_bytes):
    root = ET.fromstring(xml_bytes)
    now = datetime.now(timezone.utc)
    pub = next((e.text for e in root.iter() if local(e.tag) == "publicationTime"), None)
    items = []
    for rec in root.iter():
        if local(rec.tag) != "situationRecord":
            continue
        status = next((e.text for e in rec.iter() if local(e.tag) == "validityStatus"), "active")
        if status not in ("active", None):
            continue
        t0 = next((e.text for e in rec.iter() if local(e.tag) == "overallStartTime"), None)
        t1 = next((e.text for e in rec.iter() if local(e.tag) == "overallEndTime"), None)
        if t1 and (parse_time(t1) or now) < now:
            continue
        conds = sorted({e.text.strip() for e in rec.iter() if local(e.tag).endswith("ConditionType") and e.text})
        note = ""
        for e in rec.iter():
            if local(e.tag) == "generalPublicComment":
                vals = [v.text.strip() for v in e.iter() if local(v.tag) == "value" and v.text and v.text.strip()]
                note = vals[0] if vals else ""
        pts = []
        for c in rec.iter():
            if local(c.tag) == "openlrCoordinates":
                la = next((float(x.text) for x in c if local(x.tag) == "latitude"), None)
                lo = next((float(x.text) for x in c if local(x.tag) == "longitude"), None)
                if la is not None and lo is not None:
                    pts.append((la, lo))
        if not pts:
            continue
        pts = thin(pts)
        flat = []
        for la, lo in pts:
            flat += [round(la * 1e5), round(lo * 1e5)]
        items.append({"id": rec.get("id"), "c": conds or [local(rec.get(XSI) or "poorRoadConditions").split(":")[-1]],
                      "t0": t0, "t1": t1, "note": note if note.lower() != "some comment" else "", "p": flat})
    return {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "published": pub,
            "source": "https://www.transportdata.gov.lv/lv/card/18e8ab75-4cff-432d-b5cb-f4430b68f49e",
            "license": "CC0", "items": items}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file")
    ap.add_argument("--out", default=os.path.join("data", "road.json"))
    a = ap.parse_args()
    if a.file:
        with open(a.file, "rb") as f:
            raw = f.read()
    else:
        key = os.environ.get("NPP_ROAD_KEY", "").strip()
        if not key:
            sys.exit("Nav NPP_ROAD_KEY")
        raw = fetch(key)
    data = convert(raw)
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    n = sum(len(i["p"]) // 2 for i in data["items"])
    print(f"{len(data['items'])} posmi, {n} punkti, {os.path.getsize(a.out)} B -> {a.out}")


if __name__ == "__main__":
    main()
