"""Sagatavo mapi _site publicēšanai Cloudflare Workers (pēc build_data.py).

JS un datu faili tiek nokopēti mapē _site/v/ ar satura jaucējvērtību nosaukumā (piem. v/app.3f2a1b9c0d.js),
un _headers liek tos kešot gadu: kamēr fails nemainās, atkārtotā apmeklējumā pārlūks to vairs nelādē.
index.html paliek ar īsu kešu (pārlūks katru reizi pārbauda, vai nav jaunas versijas) un saņem:
  - <script> ar versiju nosaukumiem,
  - window.ASSETS = {"data/fares.json": "v/fares.….json", …}, ko app.js izmanto fetch pieprasījumiem,
  - <link rel="preload"> uz network.json, lai lejupielāde sāktos jau pirms JS izpildes.
Nemainītas datu kopijas (data/*.json) paliek arī vecajās vietās: ja lapa atvērta pāri publicēšanai
un vecā versija vairs nav pieejama, app.js ielādē tās.

Lokāli (python -m http.server) šis skripts nav vajadzīgs: bez window.ASSETS app.js lieto parastos ceļus.
"""
import hashlib, json, os, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "_site")
SCRIPTS = ["consent.js", "i18n.js", "engine.js", "app.js"]
DATA = ["data/network.json", "data/fares.json", "data/stats.json"]
STATIC = ["favicon.svg", "favicon.ico", "apple-touch-icon.png", "og-image.png"]

HEADERS = """\
/v/*
  Cache-Control: public, max-age=31536000, immutable
/favicon.svg
  Cache-Control: public, max-age=604800
/favicon.ico
  Cache-Control: public, max-age=604800
/apple-touch-icon.png
  Cache-Control: public, max-age=604800
/og-image.png
  Cache-Control: public, max-age=604800
"""


def read(p):
    with open(os.path.join(HERE, p), "rb") as f:
        return f.read()


def write(p, b):
    dst = os.path.join(OUT, p)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "wb") as f:
        f.write(b)


def versioned(p, b):
    """Ieraksta b kā v/<nosaukums>.<jaucējvērtība><paplašinājums> un atgriež šo ceļu."""
    stem, ext = os.path.splitext(os.path.basename(p))
    v = "v/%s.%s%s" % (stem, hashlib.sha256(b).hexdigest()[:10], ext)
    write(v, b)
    return v


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    assets = {}
    for p in DATA:
        b = read(p)
        write(p, b)  # nemainīta kopija rezervei
        assets[p] = versioned(p, b)
    html = read("index.html").decode("utf-8")
    for p in SCRIPTS:
        b = read(p)
        tag = '<script src="%s"></script>' % p
        if html.count(tag) != 1:
            sys.exit("index.html: neatradu %s" % tag)
        html = html.replace(tag, '<script src="%s"></script>' % versioned(p, b))
    inject = '<script>window.ASSETS=%s</script>\n' % json.dumps(assets, separators=(",", ":"))
    first = '<script src="v/consent.'
    if html.count(first) != 1:
        sys.exit("index.html: neatradu consent.js")
    html = html.replace(first, inject + first)
    pre = '<link rel="preload" href="%s" as="fetch" crossorigin>\n' % assets["data/network.json"]
    if html.count("</head>") != 1:
        sys.exit("index.html: neatradu </head>")
    html = html.replace("</head>", pre + "</head>")
    write("index.html", html.encode("utf-8"))
    for p in STATIC:
        write(p, read(p))
    write("_headers", HEADERS.encode("utf-8"))
    for k, v in assets.items():
        print(k, "->", v)


if __name__ == "__main__":
    main()
