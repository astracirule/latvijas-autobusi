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

Drošība: _headers visām lapām liek HSTS, CSP un citas drošības galvenes (OWASP Secure Headers).
CSP atļauj tikai index.html iekļautos <script> blokus pēc to sha256, ko aprēķina šeit no gatavā HTML,
jo window.ASSETS mainās ar katru publicēšanu. Ja pievieno jaunu ārēju avotu (fetch, skripts, fonts),
tas jāieraksta CSP, citādi pārlūks to bloķēs. Rodas arī .well-known/security.txt ar derīgumu gadu uz priekšu
(lapa tiek pārbūvēta katru dienu, tāpēc tas nekad nenoveco).
"""
import base64, datetime, hashlib, json, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "_site")
SCRIPTS = ["consent.js", "i18n.js", "engine.js", "stats_core.js", "app.js"]
DATA = ["data/network.json", "data/fares.json", "data/stats.json", "data/novadi.json"]
STATIC = ["favicon.svg", "favicon.ico", "apple-touch-icon.png", "og-image.png"]

CSP = {
    "default-src": ["'self'"],
    # + iekļauto <script> bloku jaucējvērtības; GTM ielādē tikai pēc piekrišanas (consent.js)
    "script-src": ["'self'", "https://www.googletagmanager.com"],
    # style="" atribūti HTML un JS veidotajā saturā
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["https://fonts.gstatic.com"],
    # pamatkartes flīzes (OpenStreetMap)
    "img-src": ["'self'", "data:", "https://tile.openstreetmap.org", "https://*.google-analytics.com", "https://*.googletagmanager.com"],
    # road.json/traffic.json no GitHub, atsauksmju forma, Google Analytics 4
    "connect-src": ["'self'", "https://raw.githubusercontent.com", "https://api.web3forms.com",
                    "https://*.google-analytics.com", "https://*.analytics.google.com",
                    "https://*.googletagmanager.com"],
    "frame-ancestors": ["'self'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "object-src": ["'none'"],
}
SECURITY = """\
/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(self), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
  Content-Security-Policy: %s
"""
SECURITY_TXT = """\
Contact: https://github.com/astracirule/latvijas-autobusi/security/advisories/new
Expires: %s
Preferred-Languages: lv, en
Canonical: https://brauc.online/.well-known/security.txt
"""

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
/.well-known/security.txt
  Content-Type: text/plain; charset=utf-8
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


def security_headers(html):
    """_headers bloks /* ar CSP, kurā ir visu index.html iekļauto <script> bloku sha256."""
    if re.search(r"<script(?![^>]*\ssrc=)[^>]+>", html):
        sys.exit("index.html: iekļautam <script> ir atribūti; CSP jaucējvērtības to neaptver")
    hashes = ["'sha256-%s'" % base64.b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode()
              for s in re.findall(r"<script>(.*?)</script>", html, re.S)]
    if re.search(r"\son[a-z]+=", html, re.I):
        sys.exit("index.html: atrasts on…= notikumu atribūts; CSP to bloķēs")
    csp = dict(CSP, **{"script-src": CSP["script-src"] + hashes})
    return SECURITY % "; ".join("%s %s" % (k, " ".join(v)) for k, v in csp.items())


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
    write("_headers", (security_headers(html) + HEADERS).encode("utf-8"))
    expires = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0) + datetime.timedelta(days=365)
    write(".well-known/security.txt", (SECURITY_TXT % expires.strftime("%Y-%m-%dT%H:%M:%SZ")).encode("utf-8"))
    for k, v in assets.items():
        print(k, "->", v)


if __name__ == "__main__":
    main()
