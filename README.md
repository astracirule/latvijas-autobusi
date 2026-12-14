# Pa Latviju ar autobusu

**Lapa: [brauc.online](https://brauc.online/)** (GitHub Pages ar savu domēnu).

Statiska mājas lapa brauciena plānošanai ar Latvijas starppilsētu un vietējās nozīmes autobusiem,
balstoties uz data.gov.lv datu kopu
[Autobusu kustības saraksts starppilsētu un vietējās nozīmes maršrutos](https://data.gov.lv/dati/lv/dataset/autobusu-kustibas-saraksts-starppilsetu-un-vietejas-nozimes-marsrutos) (GTFS).

## Sadaļas
- **Plānot braucienu**: līdz 5 variantiem ar pārsēšanos un kājām ejamiem posmiem starp tuvām pieturām. Laiku var norādīt kā „Izbraukt pēc” (agrākā ierašanās) vai „Ierasties līdz” (vēlākā izbraukšana, apgrieztais CSA; ņem vērā arī iepriekšējās dienas reisus; labākais variants saraksta augšā, varianti sagrupēti pa izbraukšanas dienām).
  Katram reisam rāda biļetes cenu pēc data.gov.lv tarifiem un brauciena kopsummu; lētākais variants ir atzīmēts.
  Komercreisiem (numurs sākas ar „K”, piem. Lux Express) datu kopā cena ir 0,00 €, t.i., nav norādīta —
  lapa tos rāda kā „cena nav norādīta”, nevis bezmaksas.
  Ja konkrētajā dienā savienojuma nav, lapa parāda, kurās no tuvākajām 14 dienām uz galamērķi kursē autobuss.
  Poga „Mana atrašanās vieta” aizpilda „No” ar tuvāko pieturu, kurā kursē autobusi (pārlūka Geolocation API;
  atrašanās vieta netiek nekur sūtīta). Kad atļauja dota, to dara automātiski katrā apmeklējumā.
  Virzienu „No → Uz” var pievienot iecienītajiem; tie glabājas pārlūka `localStorage` un ir redzami formas augšā.
  Ja izvēlētā brauciena autobuss pēc saraksta jau ir ceļā, posmā redzams, kur tas ir tagad, un kartē ir tā marķieris.
- **Autobusi tagad**: visi autobusi, kas pēc kustības saraksta šobrīd ir ceļā, kartē un sarakstā (kārtots pēc
  attāluma no vietas „No”, atlasāms pēc maršruta). Atjaunojas ik pēc 5 sekundēm.
  Tā **nav** GPS reāllaika informācija: atvērtu reāllaika datu par reģionālajiem autobusiem nav (data.gov.lv un
  Nacionālajā piekļuves punktā transportdata.gov.lv ir tikai saraksti). Vieta aprēķināta pēc Latvijas laika,
  starp pieturām pa taisnu līniju; kavējumi nav redzami. Pārbaudei var norādīt citu brīdi: `?now=2026-12-09T08:15`.
- **Slikts ceļa stāvoklis**: LVC ceļu uzturētāju ziņojumi (apledojums, sniegs, dubļi u.c.) no Nacionālā piekļuves punkta
  [transportdata.gov.lv](https://www.transportdata.gov.lv/lv/card/18e8ab75-4cff-432d-b5cb-f4430b68f49e) (DATEX II, licence CC0).
  Posmi redzami kartē; plānotājā un sadaļā „Autobusi tagad” reisi, kuru maršruts iet pa šiem posmiem, saņem brīdinājumu
  par iespējamiem kavējumiem. Reiss skaitās uz posma, ja divas secīgas pieturas ir ≤ 400 m no tā paša posma un
  attālums starp tām gar posmu atbilst attālumam starp pieturām (lai krustojums neskaitītos).
- **Lēna satiksme**: LVC satiksmes skaitītāji uz valsts autoceļiem (ātrums un apjoms pa minūtēm, ~70 vietas,
  transportdata.gov.lv, CC0). Sadaļā „Autobusi tagad” visi skaitītāji redzami kartē (zaļš — parasts ātrums,
  sarkans — lēni); plānotājā — tikai lēnie. Vieta skaitās „lēna”, ja pēdējo 5 min vidējais ātrums ir zem 70 % no šī paša
  skaitītāja stundas mediānas un vismaz par 15 km/h zemāks (un 5 min garām pabraukuši vismaz 3 transportlīdzekļi).
  Reiss saņem brīdinājumu, ja lēns skaitītājs ir ≤ 500 m no taisnes starp divām secīgām tā pieturām.
- **Kur var aizbraukt**: visas vietas, kuras var sasniegt 1–14 stundu laikā, iekrāsotas kartē.
- **Statistika**: reisi pa stundām un dienām, pārvadātāji, pieturu blīvums, biļešu cenas, garākie maršruti,
  noslogotākās un grūti sasniedzamās vietas.

Lapa ir latviešu un angļu valodā; pārslēgs „EN/LV” ir galvenē, izvēle tiek atcerēta. Tulkojumi ir [i18n.js](i18n.js).

Maršrutēšana (Connection Scan Algorithm, [engine.js](engine.js)) notiek pārlūkā. Serveris nav vajadzīgs.

## Ceļa stāvokļa dati
[road_data.py](road_data.py) lejupielādē DATEX II datni (~14 MB) caur NPP REST API
(`POST /api/v1/get/file/download-file`, galvene `x-api-key`, `{"file_id":"1"}`) un pārveido to ~70 KB `road.json`.
Darbplūsma [.github/workflows/road.yml](.github/workflows/road.yml) to dara ik pēc ~15 min un ieraksta zarā `road-data`
(viens pārrakstāms commit). Lapa failu lasa no `raw.githubusercontent.com`; lokāli — `data/road.json`
(`python road_data.py`, ar vides mainīgo `NPP_ROAD_KEY`). Ja dati vecāki par 3 h, brīdinājumi netiek rādīti.

Vajadzīgs repository secret **`NPP_ROAD_KEY`**: datu kopas „Slikts autoceļa stāvoklis (Ceļu uzturētāju ziņojumi)” API atslēga
no transportdata.gov.lv sadaļas „Abonētās kopas”.

[traffic_data.py](traffic_data.py) tāpat ielādē datu kopas „Satiksmes apjoms un ātrums uz valsts autoceļiem (pa minūtēm)”
(~20 MB, pēdējā stunda) un „Satiksmes uzskaites iekārtu atrašanās vietas” un raksta ~9 KB `traffic.json` tajā pašā zarā
(lokāli `data/traffic.json`). Vajadzīgi secrets **`NPP_TRAFFIC_KEY`** un **`NPP_SITES_KEY`** (abu kopu API atslēgas).
Ja mērījumi vecāki par 1 h, skaitītāji netiek rādīti. Ja viena datu kopa neizdodas, otru darbplūsma tik un tā publicē.

## Analītika un sīkdatnes
[consent.js](consent.js) parāda sīkdatņu piekrišanas joslu un tikai pēc „Piekrītu” ielādē Google Tag Manager
(`GTM-MVTH89SJ`, Consent Mode v2, noklusējumā viss „denied”). Pēc atteikuma GTM netiek ielādēts; ja piekrišanu atsauc
(„Sīkdatņu iestatījumi” lapas apakšā), `_ga` sīkdatnes tiek izdzēstas. Lokāli (localhost) un iframe skatā analītika
ir izslēgta; testēšanai `?ga=test` (viss, izņemot GTM ielādi) vai `?ga=1`.

## Palaišana
```
python -m http.server 8765
```
un atver http://localhost:8765/ (lapu nevar atvērt kā failu, jo tā ielādē `data/*.json` ar `fetch`).

## Datu atjaunošana
Datu kopa tiek atjaunota katru dienu. Svaigus datus lejupielādē un pārveido ar:
```
python build_data.py --download
```
Skripts ieraksta `gtfs/` (izejas CSV, ~100 MB kopā ar cenām) un ģenerē `data/network.json`, `data/fares.json` un `data/stats.json`.

## Publicēšana GitHub Pages
1. GitHub izveido jaunu publisku repozitoriju (piem. `latvijas-autobusi`), bez README.
2. Šajā mapē:
   ```
   git commit -m "Pa Latviju ar autobusu"
   git remote add origin https://github.com/<lietotājs>/latvijas-autobusi.git
   git push -u origin main
   ```
3. Repozitorijā **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. **Actions** cilnē palaiž „Atjaunot datus un publicēt” (vai pagaida nākamo push).
   Lapa būs adresē `https://<lietotājs>.github.io/latvijas-autobusi/`.
5. Savs domēns (pēc izvēles, šeit `brauc.online`): pie reģistratora A ieraksti `@` → `185.199.108.153`,
   `185.199.109.153`, `185.199.110.153`, `185.199.111.153` (un AAAA `2606:50c0:8000::153` … `8003::153`),
   CNAME `www` → `<lietotājs>.github.io`; tad **Settings → Pages → Custom domain** un **Enforce HTTPS**.
   Ar GitHub Actions publicēšanu `CNAME` fails repozitorijā nav vajadzīgs; vecā github.io adrese pāradresē uz domēnu.

Darbplūsma [.github/workflows/pages.yml](.github/workflows/pages.yml) katru rītu 05:15 UTC lejupielādē svaigus
datus no data.gov.lv, pārbūvē `data/*.json` un publicē lapu no jauna.

## Publicēšana Cloudflare (pāreja no GitHub Pages)
Lapa ir Cloudflare Worker tikai ar statiskajiem failiem ([wrangler.toml](wrangler.toml)); dati joprojām tiek būvēti GitHub Actions.
Pārejas laikā darbplūsma publicē abās vietās.
1. Cloudflare panelī vienreiz atver **Workers & Pages**, lai kontam izveidotos `workers.dev` apakšdomēns.
2. **My Profile → API Tokens → Create Token**, veidne **Edit Cloudflare Workers** (konts: savs, zona: `brauc.online`).
3. GitHub repozitorijā **Settings → Secrets and variables → Actions** pievieno `CLOUDFLARE_API_TOKEN` (tokens)
   un `CLOUDFLARE_ACCOUNT_ID` (Account ID no Cloudflare **Workers & Pages** lapas).
4. **Actions** cilnē palaiž „Atjaunot datus un publicēt”. Lapa būs adresē `https://brauc.<apakšdomēns>.workers.dev`.
5. Kad tur viss pārbaudīts: Cloudflare DNS izdzēš GitHub ierakstus (A/AAAA `brauc.online`, CNAME `www`)
   un publicē ar domēniem `wrangler.toml` sadaļā `routes` (DNS ierakstus un sertifikātus izveido `wrangler deploy`).
6. Cloudflare **Rules → Redirect Rules**, veidne „Redirect from WWW to root”, lai `www.brauc.online` pāradresē uz `brauc.online`.
7. Pēc tam GitHub Pages atslēdz (**Settings → Pages**) un no darbplūsmas izņem GitHub Pages soļus.
