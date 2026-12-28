# Pa Latviju ar sabiedrisko transportu

**Lapa: [brauc.online](https://brauc.online/)** (Cloudflare Workers ar savu domēnu) · **MCP serveris Claude: `https://brauc.online/mcp`**

Dokumentācija: [tehniskais apraksts](docs/TEHNISKAIS_APRAKSTS.md) · [lietotāja pamācība](docs/LIETOTAJA_PAMACIBA.md) · [uzvednes un MI kļūdas](uzvednes.md)

Mājas lapa brauciena plānošanai ar Latvijas starppilsētu un vietējās nozīmes autobusiem un Vivi vilcieniem,
balstoties uz data.gov.lv datu kopām (abas CC0, publicē ATD)
[Autobusu kustības saraksts starppilsētu un vietējās nozīmes maršrutos](https://data.gov.lv/dati/lv/dataset/autobusu-kustibas-saraksts-starppilsetu-un-vietejas-nozimes-marsrutos) (GTFS) un
[Vilcienu kustības saraksts iekšzemes dzelzceļa maršrutos](https://data.gov.lv/dati/lv/dataset/iekszemes-dzelzcela-vilcienu-kustibas-saraksts-gtfs-formata) (GTFS, vivi.lv).
Pārsēšanās starp vilcienu un autobusu notiek pa kājām ejamiem posmiem kā starp autobusu pieturām.

## Sadaļas
- **Plānot braucienu**: līdz 5 variantiem ar pārsēšanos un kājām ejamiem posmiem starp tuvām pieturām. Laiku var norādīt kā „Izbraukt pēc” (agrākā ierašanās) vai „Ierasties līdz” (vēlākā izbraukšana, apgrieztais CSA; ņem vērā arī iepriekšējās dienas reisus; labākais variants saraksta augšā, varianti sagrupēti pa izbraukšanas dienām).
  Katram reisam rāda biļetes cenu pēc data.gov.lv tarifiem un brauciena kopsummu; lētākais variants ir atzīmēts.
  Komercreisiem (numurs sākas ar „K”, piem. Lux Express) datu kopā cena ir 0,00 €, t.i., nav norādīta —
  lapa tos rāda kā „cena nav norādīta”, nevis bezmaksas.
  Ja konkrētajā dienā savienojuma nav, lapa parāda, kurās no tuvākajām 14 dienām no sākuma uz galamērķi var aizbraukt.
  Pēc meklēšanas adresē ir viss brauciens (no, uz, datums, laiks, variants), un poga „Kopīgot” to nosūta vai nokopē.
  Poga „Mana atrašanās vieta” aizpilda „No” ar tuvāko pieturu, kurā kursē autobusi (pārlūka Geolocation API;
  atrašanās vieta netiek nekur sūtīta). Kad atļauja dota, to dara automātiski katrā apmeklējumā.
  Virzienu „No → Uz” var pievienot iecienītajiem; tie glabājas pārlūka `localStorage` un ir redzami formas augšā.
  Ja izvēlētā brauciena autobuss pēc saraksta jau ir ceļā, posmā redzams, kur tas ir tagad, un kartē ir tā marķieris.
- **Šobrīd** (agrāk „Autobusi tagad”): visi autobusi un vilcieni, kas pēc kustības saraksta šobrīd ir ceļā, kartē un sarakstā (kārtots pēc
  attāluma no vietas „No”, atlasāms pēc maršruta). Atjaunojas ik pēc 5 sekundēm.
  Tā **nav** GPS reāllaika informācija: atvērtu reāllaika datu par reģionālajiem autobusiem nav (data.gov.lv un
  Nacionālajā piekļuves punktā transportdata.gov.lv ir tikai saraksti). Vieta aprēķināta pēc Latvijas laika,
  starp pieturām pa taisnu līniju; kavējumi nav redzami. Pārbaudei var norādīt citu brīdi: `?now=2026-12-09T08:15`.
- **Slikts ceļa stāvoklis**: LVC ceļu uzturētāju ziņojumi (apledojums, sniegs, dubļi u.c.) no Nacionālā piekļuves punkta
  [transportdata.gov.lv](https://www.transportdata.gov.lv/lv/card/18e8ab75-4cff-432d-b5cb-f4430b68f49e) (DATEX II, licence CC0).
  Posmi redzami kartē; plānotājā un sadaļā „Šobrīd” reisi, kuru maršruts iet pa šiem posmiem, saņem brīdinājumu
  par iespējamiem kavējumiem. Reiss skaitās uz posma, ja divas secīgas pieturas ir ≤ 400 m no tā paša posma un
  attālums starp tām gar posmu atbilst attālumam starp pieturām (lai krustojums neskaitītos).
- **Lēna satiksme**: LVC satiksmes skaitītāji uz valsts autoceļiem (ātrums un apjoms pa minūtēm, ~70 vietas,
  transportdata.gov.lv, CC0). Sadaļā „Šobrīd” visi skaitītāji redzami kartē (zaļš — parasts ātrums,
  sarkans — lēni); plānotājā — tikai lēnie. Vieta skaitās „lēna”, ja pēdējo 5 min vidējais ātrums ir zem 70 % no šī paša
  skaitītāja stundas mediānas un vismaz par 15 km/h zemāks (un 5 min garām pabraukuši vismaz 3 transportlīdzekļi).
  Reiss saņem brīdinājumu, ja lēns skaitītājs ir ≤ 500 m no taisnes starp divām secīgām tā pieturām.
- **Kur var aizbraukt**: visas vietas, kuras var sasniegt 1–14 stundu laikā, iekrāsotas kartē.
- **Statistika**: reisi pa stundām un dienām, pārvadātāji, pieturu blīvums, biļešu cenas, garākie maršruti,
  noslogotākās un grūti sasniedzamās vietas. Pārslēgs „Visi / Autobusi / Vilcieni” rāda visu statistiku un pārklājuma
  karti atsevišķi katram transportam (`stats.json` laukā `modes`: `bus` un `rail`; vilcieni = route_type 2, t.i., Vivi un bānītis).

Lapa ir latviešu un angļu valodā; pārslēgs „EN/LV” ir galvenē, izvēle tiek atcerēta. Tulkojumi ir [i18n.js](i18n.js).

Maršrutēšana (Connection Scan Algorithm, [engine.js](engine.js)) notiek pārlūkā; plānotājam serveris nav vajadzīgs.

## Vietas, ziņojumi un MCP
- **Vietas** (`#vietas`, `#vieta/<id>`): ~5500 vietu saraksts ar meklēšanu un atlasi pēc novada, atiešanu skaita un
  iespējas aizbraukt līdz novada centram; vietas lapā apkalpojums un apmeklētāju ziņojumi ar formu.
- **Datubāze**: Cloudflare D1 ([migrations/](migrations/)) ar tabulām `novadi` → `vietas` → `zinojumi`. `novadi` un `vietas`
  katru rītu aizpilda [db_data.js](db_data.js) ar tiem pašiem aprēķiniem kā statistikā ([stats_core.js](stats_core.js));
  ziņojumus raksta forma.
- **API** ([api.js](api.js)): `GET /api/meta`, `/api/novadi`, `/api/vietas`, `/api/vietas/:id`, `POST /api/zinojumi`.
  Ziņojuma datus pārbauda serverī (veids no saraksta, teksts 10–500 zīmes bez saitēm, vieta eksistē, limits pret pārpludināšanu).
- **MCP serveris** ([mcp.js](mcp.js)): `POST https://brauc.online/mcp` (Streamable HTTP bez sesijām, bez pieslēgšanās).
  Četri tikai lasāmi rīki: `meklet_vietu`, `vietas_apkalpojums`, `novada_statistika`, `vietas_zinojumi`.
  Claude: **Settings → Connectors → Add custom connector**, adrese `https://brauc.online/mcp`.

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
ir izslēgta. Brauciena saites meklējumu (`#planotajs?no=…&uz=…`) analītikai nenodod, tikai sadaļu. Testēšanai `?ga=test` (viss, izņemot GTM ielādi) vai `?ga=1`.

## Palaišana
Vajag Node 22.5+ (`node:sqlite`). Lejupielāde nav vajadzīga, jo `data/*.json` ir repozitorijā.
```
node db_data.js              # data/db_seed.sql (novadi, vietas)
node tools/dev.mjs           # http://127.0.0.1:8787 — lapa, /api un /mcp; D1 vietā data/dev.sqlite
node --test tests/*.test.mjs # 18 API un MCP testi
```
Tikai lapai bez datubāzes pietiek ar `python -m http.server 8765` (lapu nevar atvērt kā failu, jo tā ielādē `data/*.json` ar `fetch`).
Ar Cloudflare rīkiem: `python build_site.py`, `npx wrangler d1 migrations apply brauc --local`,
`npx wrangler d1 execute brauc --local --file data/db_seed.sql`, `npx wrangler dev`.

## Datu atjaunošana
Datu kopa tiek atjaunota katru dienu. Svaigus datus lejupielādē un pārveido ar:
```
python build_data.py --download
```
Skripts ieraksta `gtfs/` (autobusu CSV, ~100 MB kopā ar cenām) un `gtfs/vivi/` (vilcienu GTFS .txt) un ģenerē
`data/network.json`, `data/fares.json` un `data/stats.json`. Bez mapes `gtfs/vivi` (`--gtfs` ar vecākiem datiem) būvē tikai autobusus.
Vilcienu datu īpatnības, ko skripts apstrādā: ID iegūst prefiksu `v:` (lai nesakristu ar autobusu ID); `routes.txt`
nav `agency_id` (viens pārvadātājs); cenas ir starp stacijām bez `route_id`, tāpēc attiecas uz katru maršrutu caur abām
stacijām; daudzos reisos katra stacija ierakstīta divreiz pēc kārtas — tās apvieno. Stacija saucas tāpat kā autobusu
pietura „<vieta> stacija” līdz 400 m (piem., Ogre → „Ogres stacija”), lai abas būtu viena vieta; ja tāda paša nosaukuma
autobusu pietura ir tikai tālāk par 1,5 km, stacijai pievieno „(stacija)”. Saskarnē vilcieniem bez numura rāda „Vilciens”.
`network.json` ir kompaktā formātā (`"v": 2`): reisi sakārtoti pēc maršruta, pieturas pārnumurētas secībā, kādā tās
sastopamas reisos, un pieturu secības un koordinātas glabātas kā starpības (saspiests ~2× mazāks). Pārlūkā to parastajā
formā atpako `unpackNetwork` ([engine.js](engine.js)).

## Publicēšana (Cloudflare Workers)
Lapa ir Cloudflare Worker ar statiskajiem failiem un D1 datubāzi ([wrangler.toml](wrangler.toml)); caur [worker.js](worker.js)
iet tikai `/api/*` un `/mcp`, pārējos failus Cloudflare atdod tieši.
Darbplūsma [.github/workflows/pages.yml](.github/workflows/pages.yml) katru rītu 05:15 UTC (un pēc katra push uz `main`)
lejupielādē svaigus datus no data.gov.lv, pārbūvē `data/*.json` un `data/db_seed.sql`, palaiž testus (ja neiziet, nepublicē),
ar [build_site.py](build_site.py) sagatavo mapi `_site`, atjaunina D1 (`wrangler d1 migrations apply`, `wrangler d1 execute`) un publicē ar `wrangler deploy`.
Galvenais zars ir aizsargāts: izmaiņas tajā nonāk tikai caur pull request.

Kešošana: `build_site.py` JS un datu failus ieliek mapē `_site/v/` ar satura jaucējvērtību nosaukumā (piem. `v/app.93c2eec61f.js`),
un `_site/_headers` liek tos kešot gadu (`immutable`). `index.html` pārlūks pārbauda katrā apmeklējumā, tāpēc jauna
versija parādās uzreiz, bet nemainīti faili (piem. `network.json` dienās, kad saraksts nav mainījies) netiek lādēti vēlreiz.
`network.json` lejupielāde sākas jau `<head>` (`preload`). Lokāli `build_site.py` nav vajadzīgs.

Vienreizēja iestatīšana:
1. Cloudflare panelī vienreiz atver **Workers & Pages**, lai kontam izveidotos `workers.dev` apakšdomēns.
2. **My Profile → API Tokens → Create Token**, veidne **Edit Cloudflare Workers** (konts: savs, zona: `brauc.online`), un tokenam pievieno arī **D1: Edit**.
3. GitHub repozitorijā **Settings → Secrets and variables → Actions** pievieno `CLOUDFLARE_API_TOKEN` (tokens)
   un `CLOUDFLARE_ACCOUNT_ID` (Account ID no Cloudflare **Workers & Pages** lapas).
4. Domēna DNS pārvalda Cloudflare. `brauc.online` un `www.brauc.online` ir Worker domēni (`wrangler.toml` → `routes`);
   to DNS ierakstus un sertifikātus izveido `wrangler deploy`, tāpēc šiem nosaukumiem nedrīkst būt citu A/AAAA/CNAME ierakstu.
5. **Rules → Redirect Rules** („Redirect from WWW to root”) pāradresē `www` uz `brauc.online`;
   **SSL/TLS → Edge Certificates → Always Use HTTPS** pāradresē `http://` uz `https://`.

`workers.dev` adrese ir izslēgta (`workers_dev = false`), lai lapai nebūtu otra publiska eksemplāra.
Pārbaudēm lokāli: `python build_site.py`, tad `npx wrangler dev` (rāda arī `_headers` galvenes).
