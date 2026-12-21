# Tehniskais apraksts: brauc.online

**Lapa:** https://brauc.online · **MCP serveris:** https://brauc.online/mcp · **Kods:** https://github.com/astracirule/latvijas-autobusi

brauc.online ir brauciena plānotājs Latvijas starppilsētu un vietējās nozīmes autobusiem un Vivi vilcieniem.
Plānotājs strādā pārlūkā. Bez tā lapā ir vietu saraksts ar ziņojumiem, kas glabājas datubāzē, un MCP serveris,
caur kuru tos pašus datus var lasīt Claude.

## 1. Uzbūve

```mermaid
flowchart LR
  subgraph GH[GitHub Actions, katru rītu 05:15 UTC un pēc katra push]
    DL[build_data.py<br>lejupielādē GTFS] --> DB1[db_data.js<br>novadi, vietas → SQL]
    DB1 --> T[node --test<br>18 testi]
    T --> BS[build_site.py<br>_site ar versijām]
    BS --> W[wrangler<br>migrācijas, dati, deploy]
  end
  DGL[(data.gov.lv<br>autobusu GTFS, CC0)] --> DL
  VIVI[(vivi.lv<br>vilcienu GTFS, CC0)] --> DL
  W --> CF

  subgraph CF[Cloudflare Workers, brauc.online]
    A[Statiskie faili<br>index.html, app.js, data/*.json]
    WK[worker.js → api.js<br>/api/*]
    M[mcp.js<br>/mcp]
    D[(D1 datubāze<br>novadi, vietas, ziņojumi)]
    WK --> D
    M --> D
  end

  P[Pārlūks] -->|lapa, plānotājs| A
  P -->|vietu saraksts, ziņojumi| WK
  C[Claude] -->|JSON-RPC| M

  subgraph GR[GitHub Actions road.yml, ik ~15 min]
    RD[road_data.py, traffic_data.py] --> RB[zars road-data<br>road.json, traffic.json]
  end
  NPP[(transportdata.gov.lv<br>ceļa stāvoklis, satiksme, CC0)] --> RD
  RB -->|raw.githubusercontent.com| P
```

| Daļa | Faili | Ko dara |
|---|---|---|
| Lapa | `index.html`, `app.js`, `engine.js`, `stats_core.js`, `i18n.js` | Plānotājs (Connection Scan Algorithm pārlūkā), karte, statistika, vietu skati. Latviski un angliski. |
| API | `worker.js`, `api.js` | `/api/*` lapas vietu skatiem un ziņojumu formai. Datus pārbauda serverī. |
| MCP | `mcp.js` | `/mcp` Claude savienotājam, četri tikai lasāmi rīki. |
| Datubāze | `migrations/*.sql`, `db_data.js` | Cloudflare D1 (SQLite). Tabulu struktūra ir migrācijās, dati nāk no GTFS katru rītu. |
| Datu sagatavošana | `build_data.py`, `novadi_data.py`, `road_data.py`, `traffic_data.py` | GTFS → `data/*.json`. Ceļa stāvoklis un satiksme nāk no transportdata.gov.lv ik pēc 15 min. |
| Publicēšana | `.github/workflows/pages.yml`, `build_site.py`, `wrangler.toml` | GitHub Actions būvē lapu, palaiž testus un publicē to Cloudflare Workers. |
| Testi | `tests/api.test.mjs`, `tests/mcp.test.mjs`, `tests/d1.mjs` | 18 testi ar īstu SQLite tās pašas migrācijas un datiem. |

Plānotājs un statistika izmanto statiskus JSON failus, jo maršrutu meklēšanai pārlūkā vajag visu tīklu uzreiz.
Datubāze glabā to, kas mainās no lietotāju darbībām (ziņojumi), un to, ko vajag meklēt un atlasīt serverī (vietas).
Statistikas aprēķini ir vienā failā `stats_core.js`, ko izmanto gan lapa, gan `db_data.js`. Tāpēc datubāzē un
statistikas kartītē ir vieni un tie paši skaitļi, un to pārbauda tests.

### Datu avoti

Visi avoti ir atvērtie dati ar licenci CC0.

| Avots | Datu kopa | Kur lapā izmanto | Kā atjaunojas |
|---|---|---|---|
| data.gov.lv | [Autobusu kustības saraksts starppilsētu un vietējās nozīmes maršrutos](https://data.gov.lv/dati/lv/dataset/autobusu-kustibas-saraksts-starppilsetu-un-vietejas-nozimes-marsrutos) (GTFS, ATD) | Plānotājs, statistika, tabula `vietas` | Katru rītu, `build_data.py --download` |
| vivi.lv | [Vilcienu kustības saraksts iekšzemes dzelzceļa maršrutos](https://data.gov.lv/dati/lv/dataset/iekszemes-dzelzcela-vilcienu-kustibas-saraksts-gtfs-formata) (GTFS, Vivi un Gulbenes–Alūksnes bānītis) | Vilcieni plānotājā un statistikā, pārsēšanās starp vilcienu un autobusu | Katru rītu kopā ar autobusiem. Datu kopa ir aprakstīta data.gov.lv, bet GTFS fails tiek lejupielādēts no vivi.lv |
| data.gov.lv | [Administratīvās teritorijas 2026](https://data.gov.lv/dati/dataset/atr) (VARAM) | Tabula `novadi`, vietas novads un novada centrs | Ar roku, `novadi_data.py`, jo robežas mainās reti. Rezultāts `data/novadi.json` ir repozitorijā |
| transportdata.gov.lv | Nacionālā piekļuves punkta kopa 212: LVC ceļu uzturētāju ziņojumi par ceļa stāvokli (DATEX II) | Brīdinājums „Slikts ceļa stāvoklis” plānotājā un sadaļā „Šobrīd” | Ik pēc ~15 min, `road.yml` → `road_data.py` (atslēga `NPP_ROAD_KEY`) |
| transportdata.gov.lv | „Satiksmes apjoms un ātrums uz valsts autoceļiem (pa minūtēm)” un „Satiksmes uzskaites iekārtu atrašanās vietas” | „Lēna satiksme” kartē un brīdinājumos | Ik pēc ~15 min, `road.yml` → `traffic_data.py` (atslēgas `NPP_TRAFFIC_KEY`, `NPP_SITES_KEY`) |

- **Vilcienu dati ir obligāti.** Ja vivi.lv lejupielāde neizdodas, `build_data.py` beidzas ar kļūdu, un publicēšana
  apstājas. Lapā paliek iepriekšējā versija ar vilcieniem, nevis klusībā tiek publicēti tikai autobusi. vivi.lv atbild
  ar 403 uz Python noklusējuma User-Agent, tāpēc lejupielāde izmanto vispārīgu nosaukumu.
- **transportdata.gov.lv dati nenonāk datubāzē.** `road.yml` ieraksta `road.json` un `traffic.json` atsevišķā zarā
  `road-data`, un lapa tos lasa tieši no `raw.githubusercontent.com`, tāpēc lapa nav jāpārpublicē ik pēc 15 min. Ja viena
  datu kopa neizdodas, paliek tās iepriekšējā versija, un lapa pārāk vecus datus neņem vērā.

## 2. Datubāze

Trīs saistītas tabulas un tabula `meta` (datu kopas apraksts):

```mermaid
erDiagram
  novadi ||--o{ vietas : "novads_atvk"
  vietas ||--o{ zinojumi : "vieta_id"
  novadi {
    text atvk PK "ATVK kods"
    text nosaukums "UNIQUE"
    text centrs
    int valstspilseta
  }
  vietas {
    text id PK "mazākais GTFS stop_id"
    text nosaukums
    text novads_atvk FK
    int reisi_darbdiena
    text limenis
    text centrs_rezultats
    int aktiva
  }
  zinojumi {
    int id PK
    text vieta_id FK
    text tips "CHECK: 5 vērtības"
    text teksts "10–500 zīmes"
    text izveidots
  }
```

| Tabula | Ieraksti | Avots |
|---|---|---|
| `novadi` | 42 | VARAM 2026 administratīvās teritorijas (data.gov.lv, CC0) |
| `vietas` | ~5500 | Autobusu GTFS (data.gov.lv) un vilcienu GTFS (vivi.lv), CC0: vienāda nosaukuma pieturas līdz 1,5 km ir viena vieta |
| `zinojumi` | lietotāju | Lapas forma `#vieta/<id>` → `POST /api/zinojumi` |

- **Vietas ID ir stabils** starp dienām: tas ir vietas mazākais GTFS `stop_id` (vilcieniem ar prefiksu `v:`). Tāpēc ziņojumi
  paliek piesaistīti pareizajai vietai arī pēc rīta datu atjaunošanas.
- **Atjaunošana nedzēš datus.** Rītā `novadi` un `vietas` tiek ierakstīti ar `INSERT … ON CONFLICT DO UPDATE`. Vietas, kuru
  vairs nav sarakstā, saņem `aktiva = 0`, nevis tiek izdzēstas. Ārējās atslēgas ir `ON DELETE RESTRICT`, tāpēc vietu ar
  ziņojumiem izdzēst nevar. Ziņojumu tabulu atjaunošana neaiztiek.
- **Ierobežojumi datubāzē:** `CHECK` ziņojuma veidam un garumam, apkalpojuma līmenim un rezultātiem, `UNIQUE` novada
  nosaukumam, `NOT NULL` obligātajiem laukiem. Pat ja kāds apietu API pārbaudi, nederīgs ieraksts datubāzē netiktu.

Laukā `centrs_rezultats` ir vērtējums, vai darbdienā no vietas var būt novada centrā līdz 9:00 un atgriezties,
izbraucot pēc 16:00 (ar pārsēšanos, kā plānotājā): `ok` (turp un atpakaļ), `out` (tikai turp), `back` (tikai atpakaļ),
`no` (ne turp, ne atpakaļ) vai `centrs` (vieta pašā centrā). Novadu nosaka pēc VARAM robežām, nevis pēc attāluma.

## 3. API

Visas atbildes ir JSON. Kļūdu atbildēs paziņojums ir latviski un angliski (`kluda`, `error`).

| Metode un adrese | Ko dara |
|---|---|
| `GET /api/meta` | Datu kopas apraksts un ierakstu skaits |
| `GET /api/novadi` | Novadi ar vietu skaitu un vietām, no kurām nevar aizbraukt uz centru |
| `GET /api/vietas?q=&novads=&limenis=&centrs=&kartot=&lapa=` | Vietu saraksts ar meklēšanu un atlasi, 50 lapā |
| `GET /api/vietas/:id` | Viena vieta ar novadu un līdz 50 jaunākajiem ziņojumiem |
| `POST /api/zinojumi` | Jauns ziņojums `{ vieta_id, tips, teksts }` |

**Pārbaude serverī** (`parbaudit()` un `jaunsZinojums()` failā `api.js`). Ziņojumu noraida ar 400 un paziņojumu pie lauka, ja:

| Ievade | Kods | Paziņojums |
|---|---|---|
| nav izvēlēts veids vai tas nav no saraksta | `tips_nederigs` | „Izvēlies ziņojuma veidu no saraksta.” |
| teksts tukšs | `teksts_tukss` | „Apraksti, kas noticis.” |
| teksts īsāks par 10 zīmēm | `teksts_iss` | „Teksts ir par īsu: vajag vismaz 10 zīmes (tagad 3).” |
| teksts garāks par 500 zīmēm | `teksts_gars` | „Teksts ir par garu: līdz 500 zīmēm (tagad 612).” |
| tekstā ir saite vai HTML | `teksts_saite` | „Tekstā nedrīkst būt saites vai HTML.” |
| vietas ID nederīgs, vietas nav vai tā vairs netiek apkalpota | `vieta_nederiga`, `vieta_nav_atrasta`, `vieta_neaktiva` | „Šādas vietas nav datubāzē.” u. c. |

Bez tam: tikai `application/json` (415), ne vairāk kā 4000 baitu (413), nederīgs JSON (400), slēpts lauks robotiem.
Pret pārpludināšanu (429) ir limits: ne vairāk kā 3 ziņojumi par vienu vietu 10 minūtēs un 60 kopā stundā. IP adreses
un citi personas dati netiek glabāti. Visi vaicājumi izmanto parametrus (`?`), nevis tekstu salīmēšanu. `LIKE`
meklēšanā speciālās rakstzīmes tiek aizsargātas.

## 4. MCP serveris

`POST https://brauc.online/mcp` atbilst MCP Streamable HTTP transportam bez sesijām. Tas atbalsta JSON-RPC 2.0
metodes `initialize`, `ping`, `tools/list` un `tools/call`, un atbildes ir parasts JSON. Visi rīki tikai lasa datus
(`readOnlyHint: true`), tāpēc autentifikācija nav vajadzīga. Rakstīt datubāzē var tikai lapas forma.

| Rīks | Parametri | Kad lietot | Ja nekas nav atrasts |
|---|---|---|---|
| `meklet_vietu` | `nosaukums`, neobligāti `novads` | Lietotājs nosauc ciemu vai pieturu, vajag atrast to un tās ID | „Neviena vieta ar nosaukumu „X” nav atrasta…” |
| `vietas_apkalpojums` | `vieta` (ID vai nosaukums) | Cik bieži atiet transports, pirmā un pēdējā atiešana, vai var tikt uz novada centru vai Rīgu līdz 9:00 un atpakaļ | „Vieta „X” nav atrasta…”; ja vietas ir vairākas, rīks tās uzskaita ar ID |
| `novada_statistika` | neobligāti `novads` | Viena novada vai visas Latvijas kopsumma: cik vietu nevar aizbraukt uz centru | „Novads „X” nav atrasts…” ar piemēriem |
| `vietas_zinojumi` | `vieta`, neobligāti `skaits` (1–20) | Vai par vietu ir ziņojumi par problēmām; mainās uzreiz pēc ziņojuma lapā | „Par vietu X ziņojumu nav…” |

Rīki atgriež tekstu latviski (`content`) un tos pašus datus JSON formā (`structuredContent`). Nederīgi argumenti
(piem. `skaits: 50`) atgriež rezultātu ar `isError: true` un paskaidrojumu, lai modelis var izlabot pieprasījumu.
Nezināms rīks vai metode atgriež JSON-RPC kļūdu (`-32602`, `-32601`).

Pārbaude ar curl:

```bash
curl -s https://brauc.online/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"novada_statistika","arguments":{"novads":"Krāslava"}}}'
```

## 5. Palaišana un izvietošana

**Lokāli** (vajag Node 22.5+ un Python 3.12; lejupielāde nav vajadzīga, jo `data/*.json` ir repozitorijā):

```bash
node db_data.js          # data/db_seed.sql no data/*.json (tie paši aprēķini kā lapā)
node tools/dev.mjs       # http://127.0.0.1:8787 — lapa, /api un /mcp; D1 vietā data/dev.sqlite
node --test tests/*.test.mjs
```

Ar Cloudflare rīkiem tas pats: `python build_site.py`, `npx wrangler d1 migrations apply brauc --local`,
`npx wrangler d1 execute brauc --local --file data/db_seed.sql`, `npx wrangler dev`.

**Internetā** viss notiek GitHub Actions (`pages.yml`) katru rītu un pēc katra sapludinātā pull request:
1. `build_data.py --download` lejupielādē svaigus autobusu GTFS datus no data.gov.lv un vilcienu GTFS no vivi.lv.
2. `db_data.js` sagatavo `data/db_seed.sql`.
3. `node --test` palaiž 18 testus. Ja kāds neiziet, publicēšana apstājas.
4. `build_site.py` sagatavo `_site` ar satura jaucējvērtību failu nosaukumos (gada kešs).
5. `wrangler d1 migrations apply`, `wrangler d1 execute` (dati) un `wrangler deploy`.

Atsevišķa darbplūsma `road.yml` ik pēc ~15 min ielādē ceļa stāvokli un satiksmes datus no transportdata.gov.lv un
ieraksta tos zarā `road-data` (sk. „Datu avoti” 1. daļā).

Galvenais zars ir aizsargāts: izmaiņas nonāk tajā tikai caur pull request.

**Slepenās vērtības** glabājas tikai GitHub Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` un
transportdata.gov.lv atslēgas `NPP_ROAD_KEY`, `NPP_TRAFFIC_KEY`, `NPP_SITES_KEY`. Kodā un vēsturē to nav.
D1 `database_id` failā `wrangler.toml` nav slepens: piekļuvi datubāzei dod tikai API tokens. Vienīgā atslēga kodā ir Web3Forms
`access_key` (sk. 6. daļu).

## 6. Drošība

- Visi dati ir publiski (data.gov.lv, transportdata.gov.lv, CC0). Ziņojumos lūdz nerakstīt personas datus, un serveris
  tos nevāc (nav IP, e-pastu, kontu).
- HTTP drošības galvenes (`_headers`): HSTS, Content-Security-Policy, `X-Content-Type-Options`, `Referrer-Policy`.
  `security.txt` atrodas `/.well-known/`.
- Python kodu pēc katras izmaiņas pārbauda Bandit (`bandit.yml`, pull request un `main`).
- Ziņojumu tekstu lapa rāda kā tekstu (aizsargāts pret HTML), un serveris noraida saites un HTML jau saglabājot.
- **Web3Forms `access_key` failā `app.js` ir apzināti atstāts kodā.** Lapas apakšā ir forma „Ieteikt uzlabojumu”, kas
  sūta ieteikumu uz lapas veidotājas e-pastu caur Web3Forms. Šī pakalpojuma atslēga ir paredzēta pārlūka kodam: tā
  ļauj tikai nosūtīt formu uz kontā jau iestatīto adresi. Ar to nevar nolasīt ziņojumus, mainīt kontu vai piekļūt
  citiem datiem, tāpēc tā nav slepena tādā nozīmē kā API tokens. Pārcelšana uz Worker slepeno mainīgo neko neaizsargātu:
  Worker tik un tā pieņemtu formu no jebkura apmeklētāja. Ļaunprātīgas izmantošanas risks ir surogātpasts. Pret to
  ir slēpts lauks robotiem, un, ja surogātpasts sāks nākt, atslēgu var atsaukt un nomainīt Web3Forms panelī. Lēmums
  pierakstīts projekta lēmumu žurnālā (2026-12-20, „Web3Forms access_key paliek app.js”).

## 7. Ierobežojumi

- **Nav reāllaika GPS.** Sadaļa „Šobrīd” rāda, kur transports ir pēc saraksta. Atvērtu reāllaika datu par reģionālajiem
  autobusiem nav.
- **Nav pilsētu transporta** (Rīgas Satiksme u. c.), tikai starppilsētu un vietējās nozīmes autobusi un Vivi vilcieni.
- **Apkalpojuma dati ir par tipisku nedēļu**, nevis svētku dienām. Vietas vērtējums ir par darbdienu.
- **Cloudflare bezmaksas plāna limiti:** Workers 100 000 pieprasījumu dienā; D1 5 milj. nolasīto un 100 000 ierakstīto
  rindu dienā, 5 GB kopā. Rīta datu ielāde ieraksta ~11 000 rindas (vietas tiek atzīmētas un pēc tam atjaunotas), tāpēc limitā ir liela rezerve.
- **Ziņojumi netiek pārbaudīti.** Tos raksta apmeklētāji, un MCP rīks to arī pasaka.
