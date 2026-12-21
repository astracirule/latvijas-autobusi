---
name: brauc-online-dev
description: Izstrādes principi brauc.online („Pa Latviju ar sabiedrisko transportu”, repozitorijs latvijas-autobusi) - kā strādāt ar lietotāju, datiem, maršrutu dzinēju, Cloudflare Worker un D1, MCP serveri, dizainu, testiem, dokumentāciju, publicēšanu caur pull request un lēmumu žurnālu. Lieto vienmēr, kad kaut ko maini, pārbaudi vai publicē latvijas-autobusi mapē vai brauc.online lapā (jauna funkcija, labojums, dati, statistika, plānotājs, API, MCP, dizains, apraksti, deploy, PR, „iepušo”, „sapludināts”), arī ja lietotājs principus nepiemin. Nelieto citiem projektiem un vienkāršiem datu jautājumiem par vietām, kam pietiek ar brauc.online MCP savienotāju.
---

# brauc.online izstrādes principi

Lapa: https://brauc.online/. Repozitorijs: GitHub astracirule/latvijas-autobusi (publisks). Principi radās darbā 7.–21.12.2026. Katram ir iemesls. Ja
situācija neiederas nevienā noteikumā, vadies pēc iemesla, nevis pēc burta.

Pirms sāc: ja ir lokālais `CLAUDE.md`, izlasi to, un sameklē lēmumu žurnālā jomu, ko mainīsi (3. daļa).

## 1. Sadarbība ar lietotāju

- Raksti latviski un uzrunā ar „Tu”.
- Vienā reizē dari vienu posmu vai vienu funkciju. Pēc tam pārbaudi (8. daļa) un parādi rezultātu: testu izvadi,
  ekrānuzņēmumus. Tikai tad piedāvā publicēt. Lietotājai jāredz, kas mainās, pirms tas nonāk publiskā lapā.
- Pēc koda izmaiņām atbildi beidz ar **„Vai iepušo?”** atsevišķā rindkopā. Pušo tikai pēc „iepušo” vai „jā, iepušo”.
  Atļauja attiecas uz šo izmaiņu, nevis uz nākamajām.
- Ja lietotāja jautā („vai tas ir pareizi?”, „kas ir šis?”), atbildi, nevis maini. Maini tikai tad, kad viņa to lūdz.
- Lietotājas lēmumi ir: dizaina virziens, ko publicēt, PR sapludināšana vai aizvēršana, konti, tokeni, Cloudflare
  un GitHub iestatījumi. Tos nepieņem pats. Piedāvā variantus ar vienu ieteikumu.

## 2. Zari, pull request un publicēšana

`main` ir aizsargāts. Lietotājas vārdiem: „taisi ar pull request atsevišķā zarā un saiti pull request atvēršanai”.

1. Jauns zars ar īsu latvisku nosaukumu (piem. `datu-avoti`, `publicesana-teksts`) no aktuālā `main`.
2. Commit ziņa latviski, virsrakstā joma un kas mainīts („Tehniskais apraksts: datu avoti vivi.lv un …”). Beigās
   atribūcijas rinda no sistēmas atgādinājuma. Ziņu raksti failā ar heredoc un `git commit -F <fails>`, jo Windows
   komandrinda bojā garumzīmes.
3. `git push -u origin <zars>` un iedod saiti
   `https://github.com/astracirule/latvijas-autobusi/compare/main...<zars>?expand=1`. Sapludina lietotāja
   (`gh` nav uzstādīts).
4. Pēc „sapludināts”: `git switch main && git pull`. Sagaidi deploy pēc sapludināšanas SHA:
   `curl -s "https://api.github.com/repos/astracirule/latvijas-autobusi/actions/runs?head_sha=<sha>"`, filtrē
   `pages.yml`. Pārbaudi live lapu ar curl (8. daļa). Tikai tad `git branch -d <zars>`.
5. Ja GitHub sapludināto zaru jau izdzēsis, jaunus commit liec jaunā zarā.

Nekad necommito lokālos failus: `decisions.jsonl`, `CLAUDE.md`, `atskaite.html`, `data/road.json`,
`data/traffic.json`, `data/db_seed.sql`, `data/dev.sqlite` (tie ir `.gitignore`). Pirms `git add` paskaties
`git status`. Liec tikai konkrētus failus, nevis `git add -A`.

## 3. Lēmumu žurnāls

`decisions.jsonl` glabā, kāpēc kas ir tā, kā ir, lai nākamā saruna neatgrieztos pie noraidīta risinājuma. Žurnāls
ir tikai lokāls (`.gitignore`), un to pārvalda `decisions` komanda no `workflow-skills`
(RobertsG-AI/claude-plugins). Komandas ceļš ir lokālajā `CLAUDE.md`.

- Pirms maini jomu vai atbildi uz „kāpēc mēs …?”, meklē: `python -X utf8 <ceļš>/decisions "<vārdi>" --titles`.
- Ieraksts pienākas, kad izvēlas vai atceļ risinājumu, kaut ko apzināti nedara vai pieņem kompromisu. Ikdienas
  labojumiem ieraksts nav vajadzīgs.
- Pievieno tikai ar `--add '<json>'` un pēc tam `--check`. Esošas rindas nekad nelabo. `by: "owner"` lietotājas
  lēmumiem ar viņas vārdu citātu, `"claude"` taviem. Lietotājas lēmumu drīkst atcelt tikai ar viņas atļauju.
  Formāts ir `CLAUDE.md`.
- Žurnālā neraksti atslēgas, tokenus, e-pastus vai privātus ceļus.

## 4. Dati

**Tikai atvērtie dati (CC0):**

| Avots | Kas | Kā nonāk lapā |
|---|---|---|
| data.gov.lv | autobusu GTFS, VARAM 2026 novadu robežas | `build_data.py --download` → `data/*.json` |
| vivi.lv | vilcienu GTFS (Vivi, Gulbenes–Alūksnes bānītis) | tas pats; Vivi kļūme aptur publicēšanu |
| transportdata.gov.lv | ceļa stāvoklis, satiksmes skaitītāji | `road.yml` ik ~15 min → zars `road-data` → raw.githubusercontent.com, D1 neiet |

- Dati tiek sagatavoti būvēšanas laikā. Lapa strādā ar statiskiem failiem, un pārlūks rēķina pats (CSA dzinējs
  `engine.js`). Serveris dara tikai to, ko statiski nevar: `/api` (D1) un `/mcp`.
- **Dīvainu vērtību neuzmini, pārbaudi pret realitāti.** Piemēri no kļūdām:
  - 0,00 € komercreisiem nozīmē „cena nav norādīta”, nevis bezmaksas.
  - Galapunktam bez atiešanām līmenis ir `NULL`, nevis „0 atiešanu”.
  - Novadu nosaka pēc tā, kurā daudzstūrī vieta atrodas, nevis pēc tuvākā centra (Vērene ir Ogres novadā).
- **Viens aprēķins vienā vietā.** `stats_core.js` lieto gan lapa, gan `db_data.js` un API. Skaitļiem lapā, API un
  MCP jāsakrīt, un tests to pārbauda. Aprēķinu maini tur, nevis dublē.
- Saraksta periods beidzas, kad beidzas īsākais avots (autobusi vai vilcieni).
- Skaitļiem, ko lieto atbildē, dokumentos vai prezentācijā, ņem publicētos datus (`https://brauc.online/data/*.json`,
  `/api/*`). Lokālie `data/*.json` var būt vairākas dienas veci.

## 5. Uzbūve un kods

- **Statiski vispirms.** Cloudflare Workers pasniedz `_site` tieši. Caur `worker.js` iet tikai `/api/*` un `/mcp`
  (`run_worker_first`). `workers_dev = false`: otra publiska lapas kopija nav vajadzīga.
- **Bez ietvariem, bundlera un npm atkarībām.** Vienkāršs JS `<script>` failos: `consent.js`, `i18n.js`,
  `engine.js`, `stats_core.js`, `app.js`. Python būvei, Node testiem un D1 datiem. `wrangler` ir piesaistīts
  versijai caur `npx`. Pirms pievieno bibliotēku vai ārēju pakalpojumu, jautā un pieraksti lēmumu.
- **Kešošana un CSP veido `build_site.py`.** Failiem satura hešs nosaukumā, kešs uz gadu. `_headers` CSP satur
  `index.html` iekļauto `<script>` sha256, ko aprēķina būvējot. Ārējs skripts, fonts vai domēns prasa CSP izmaiņu
  `build_site.py`, citādi pārlūks to bloķēs.
- **Teksti divās valodās** (`i18n.js`, latviski un angliski). Jaunu tekstu pievieno abās. Latviešu skaitļa
  saskaņojums ar `lv1`/`sk()`: „1 vieta”, „21 vieta”, „11 vietas”. Skaitļu formāts: `1 320`, `24 %`, `12,5 km`.
- **API** pārbauda ievadi serverī. Ziņojumos noraida saites un HTML. Limits bez personas datiem: 3 par vietu
  10 min, 60 stundā, bez IP.
- **MCP** (`mcp.js`): bezsesiju JSON-RPC, tikai lasīšanas rīki, bez autentifikācijas. Rīku teksti latviski ar
  pareizām skaitļa formām.
- Python kodu pārbauda Bandit (`bandit.yml`). Bandit brīdinājumu labo, nevis apklusini.

## 6. Drošība un privātums

- Slepenās vērtības ir tikai GitHub Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `NPP_ROAD_KEY`,
  `NPP_TRAFFIC_KEY`, `NPP_SITES_KEY`. Tās nekad nav kodā, žurnālā, dokumentos vai sarunā. Nelūdz lietotājai tās
  ielīmēt. Tas attiecas arī uz citiem tokeniem.
- Izņēmums: Web3Forms `access_key` paliek `app.js` (lietotājas lēmums, pamatojums tehniskā apraksta 6. daļā un
  žurnālā). Nepārcel to un necel par to trauksmi atkārtoti.
- Lietotājas e-pastu un personiskus ceļus nekur nerakstīt: ne kodā, ne dokumentos, ne commit ziņās. Repozitorijs
  ir publisks.
- Kontu, tokenu un abonementu izveide, kā arī Cloudflare un GitHub iestatījumu maiņa ir lietotājas darbība. Tu
  sagatavo soļus.
- Lejupielādei no ārienes vajag atļauju (nosaukums, avots, izmērs). Savas lapas publicētos datus lasīt drīkst.

## 7. Dizains un UX

Jebkurai redzamai izmaiņai lieto `frontend-design` skillu: prototips, ekrānuzņēmumi, lietotāja izvēlas, tad
pārnešana. Mazam labojumam pietiek ar ekrānuzņēmumu pirms un pēc.

Pieņemtais virziens (sk. žurnālu, tagi `ui`, `dizains`):

- Atsauces ir NS (mierīgums, tīrība) un 9292 (maršruta variantu izvēle, izkārtojums). HSL ir noraidīts kā pārāk
  raibs.
- Gaišā un tumšā shēma ir līdzvērtīgas. Tumšā ir neitrāli pelēka (`#0e0f11` fons, `#1a1c20` paneļi, `#222529`
  kartītes), nevis tumši zila. Akcents ir dzeltens.
- Visur fonts Inter. Galvene lapas krāsā bez zilās joslas, cilnes ir pogas.
- Plānotājā virziens D: kartītes ar rāmīti ap izvēlēto variantu un laika ass. Varianti Pirmais / Ātrākais /
  Mazāk ejot, pogas Agrāk / Vēlāk.
- Pārbaudi 390 px un 1440 px abās shēmās. Garš nosaukums („Alūksne-Korneti-Jaunlaicene-Korneti-Alūksne”) nedrīkst
  uzgulties skaitlim. Statistikas kartei jāietilpina visa Latvija (`fitLV`), arī Latgale.
- Stāvokļus raksti vārdos („Šodien reisu nav”, „Atjaunots pirms 7 min”). Statusu nekad nerādi tikai ar krāsu.
- Neapsoli to, kā nav. Lapā nav reāllaika GPS („Šobrīd” rāda pēc saraksta), nav pilsētu transporta, un dati ir par
  tipisku nedēļu.

## 8. Pārbaude

**Pirms „Vai iepušo?”:**

```bash
node db_data.js                 # data/db_seed.sql no data/*.json
node --test tests/*.test.mjs    # 18 testi; CI bez tiem nepublicē
node tools/dev.mjs              # http://127.0.0.1:8787 — lapa, /api, /mcp; D1 vietā data/dev.sqlite
```

- Izlasi, ko lapa vai rīks reāli atgriež, nevis tikai to, ka testi iziet. Tā tika pamanīts MCP „Atrastas 1 vietas”.
- Pirms labot kodu, pārbaudi testa rīku. Windows `curl` sabojā ne-ASCII tekstu („V�rene nav atrasta”), tāpēc
  pieprasījumu ar garumzīmēm sūti no UTF-8 faila (`--data-binary @fails.json`).
- Ja maini aprēķinu, salīdzini skaitļus lapā, `/api` un MCP.

**Pēc deploy:** lapa atbild 200, mainītais saturs ir redzams, `/mcp` `tools/list` atgriež 4 rīkus.

**Live lapā** nesūti atsauksmju formu, atsaki sīkdatnes, atsaki atrašanās vietu un neraksti testa ziņojumus
D1 datubāzē. Tur ir īsti lietotāju ziņojumi.

## 9. Dokumentācija

Kad mainās uzbūve, dati, API, MCP vai drošība, tajā pašā zarā atjauno:

- `README.md`;
- `docs/TEHNISKAIS_APRAKSTS.md`: Mermaid diagrammu, datu avotu tabulu, palaišanu, drošību. Mermaid pārbaudi GitHub
  renderējumā;
- `docs/LIETOTAJA_PAMACIBA.md`, ja mainās tas, ko redz lietotājs;
- `uzvednes.md` sadaļu „MI kļūdas”, ja atklājas MI kļūda: kas bija nepareizi, kā pamanīja, kā izlaboja (commit).

Dokumentos raksti vienkāršos teikumos ar konkrētiem skaitļiem. Bez atslēgām, e-pastiem un lokāliem ceļiem.
