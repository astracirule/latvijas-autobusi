# Tehniskais apraksts: brauc.online

**Lapa:** https://brauc.online · **Kods:** https://github.com/astracirule/latvijas-autobusi

brauc.online ir brauciena plānotājs Latvijas starppilsētu un vietējās nozīmes autobusiem un Vivi vilcieniem.
Plānotājs, karte un statistika strādā pārlūkā no statiskiem failiem. Sava servera koda un datubāzes lapai nav.

Līdz 29.12.2026. lapā bija arī sadaļa „Vietas” ar apmeklētāju ziņojumiem, API, Cloudflare D1 datubāze un MCP serveris
Claude. Tie noņemti, jo vairs nav vajadzīgi. Kods paliek repozitorija vēsturē (commit 5f88017).

## 1. Uzbūve

```mermaid
flowchart LR
  subgraph GH[GitHub Actions, katru rītu 05:15 UTC un pēc katra push]
    DL[build_data.py<br>lejupielādē GTFS] --> T[node --test<br>6 testi]
    T --> BS[build_site.py<br>_site ar versijām]
    BS --> W[wrangler deploy]
  end
  DGL[(data.gov.lv<br>autobusu GTFS, CC0)] --> DL
  VIVI[(vivi.lv<br>vilcienu GTFS, CC0)] --> DL
  W --> CF

  subgraph CF[Cloudflare Workers, brauc.online]
    A[Statiskie faili<br>index.html, app.js, data/*.json]
  end

  P[Pārlūks] -->|lapa, plānotājs| A

  subgraph GR[GitHub Actions road.yml, ik ~15 min]
    RD[road_data.py, traffic_data.py] --> RB[zars road-data<br>road.json, traffic.json]
  end
  NPP[(transportdata.gov.lv<br>ceļa stāvoklis, satiksme, CC0)] --> RD
  RB -->|raw.githubusercontent.com| P
```

| Daļa | Faili | Ko dara |
|---|---|---|
| Lapa | `index.html`, `app.js`, `engine.js`, `stats_core.js`, `i18n.js` | Plānotājs (Connection Scan Algorithm pārlūkā), karte, statistika. Latviski un angliski. |
| Datu sagatavošana | `build_data.py`, `novadi_data.py`, `road_data.py`, `traffic_data.py` | GTFS → `data/*.json`. Ceļa stāvoklis un satiksme nāk no transportdata.gov.lv ik pēc 15 min. |
| Publicēšana | `.github/workflows/pages.yml`, `build_site.py`, `wrangler.toml` | GitHub Actions būvē lapu, palaiž testus un publicē to Cloudflare Workers. |
| Testi | `tests/dati.test.mjs` | 6 testi: datu apjoms, nosaukumi bez saīsinājumiem, novadi un to centri, statistikas vērtējumi, maršruts Rīga–Liepāja abos laika režīmos. |

Plānotājs un statistika izmanto statiskus JSON failus, jo maršrutu meklēšanai pārlūkā vajag visu tīklu uzreiz.
Statistikas aprēķini ir atsevišķā failā `stats_core.js`, lai tos pašus aprēķinus, ko rāda lapa, varētu pārbaudīt testos.

### Datu avoti

Visi avoti ir atvērtie dati ar licenci CC0.

| Avots | Datu kopa | Kur lapā izmanto | Kā atjaunojas |
|---|---|---|---|
| data.gov.lv | [Autobusu kustības saraksts starppilsētu un vietējās nozīmes maršrutos](https://data.gov.lv/dati/lv/dataset/autobusu-kustibas-saraksts-starppilsetu-un-vietejas-nozimes-marsrutos) (GTFS, ATD) | Plānotājs, statistika | Katru rītu, `build_data.py --download` |
| vivi.lv | [Vilcienu kustības saraksts iekšzemes dzelzceļa maršrutos](https://data.gov.lv/dati/lv/dataset/iekszemes-dzelzcela-vilcienu-kustibas-saraksts-gtfs-formata) (GTFS, Vivi un Gulbenes–Alūksnes bānītis) | Vilcieni plānotājā un statistikā, pārsēšanās starp vilcienu un autobusu | Katru rītu kopā ar autobusiem. Datu kopa ir aprakstīta data.gov.lv, bet GTFS fails tiek lejupielādēts no vivi.lv |
| data.gov.lv | [Administratīvās teritorijas 2026](https://data.gov.lv/dati/dataset/atr) (VARAM) | Statistika: vietas novads un novada centrs, robežas kartē | Ar roku, `novadi_data.py`, jo robežas mainās reti. Rezultāts `data/novadi.json` ir repozitorijā |
| transportdata.gov.lv | Nacionālā piekļuves punkta kopa 212: LVC ceļu uzturētāju ziņojumi par ceļa stāvokli (DATEX II) | Brīdinājums „Slikts ceļa stāvoklis” plānotājā un sadaļā „Šobrīd” | Ik pēc ~15 min, `road.yml` → `road_data.py` (atslēga `NPP_ROAD_KEY`) |
| transportdata.gov.lv | „Satiksmes apjoms un ātrums uz valsts autoceļiem (pa minūtēm)” un „Satiksmes uzskaites iekārtu atrašanās vietas” | „Lēna satiksme” kartē un brīdinājumos | Ik pēc ~15 min, `road.yml` → `traffic_data.py` (atslēgas `NPP_TRAFFIC_KEY`, `NPP_SITES_KEY`) |

- **Vilcienu dati ir obligāti.** Ja vivi.lv lejupielāde neizdodas, `build_data.py` beidzas ar kļūdu, un publicēšana
  apstājas. Lapā paliek iepriekšējā versija ar vilcieniem, nevis klusībā tiek publicēti tikai autobusi. vivi.lv atbild
  ar 403 uz Python noklusējuma User-Agent, tāpēc lejupielāde izmanto vispārīgu nosaukumu.
- **transportdata.gov.lv dati atjaunojas atsevišķi no lapas.** `road.yml` ieraksta `road.json` un `traffic.json` atsevišķā zarā
  `road-data`, un lapa tos lasa tieši no `raw.githubusercontent.com`, tāpēc lapa nav jāpārpublicē ik pēc 15 min. Ja viena
  datu kopa neizdodas, paliek tās iepriekšējā versija, un lapa pārāk vecus datus neņem vērā.

## 2. Statistikas vērtējums

Katrai vietai aprēķina, vai darbdienā no vietas var būt novada centrā līdz 9:00 un atgriezties,
izbraucot pēc 16:00 (ar pārsēšanos, kā plānotājā): `ok` (turp un atpakaļ), `out` (tikai turp), `back` (tikai atpakaļ),
`no` (ne turp, ne atpakaļ) vai `centrs` (vieta pašā centrā). Novadu nosaka pēc VARAM robežām, nevis pēc attāluma.

## 3. Palaišana un izvietošana

**Lokāli** (vajag Python 3.12 un testiem Node 22+; lejupielāde nav vajadzīga, jo `data/*.json` ir repozitorijā):

```bash
python -m http.server 8765   # http://127.0.0.1:8765
node --test tests/*.test.mjs
```

Ar Cloudflare rīkiem: `python build_site.py`, tad `npx wrangler dev`.

**Internetā** viss notiek GitHub Actions (`pages.yml`) katru rītu un pēc katra sapludinātā pull request:
1. `build_data.py --download` lejupielādē svaigus autobusu GTFS datus no data.gov.lv un vilcienu GTFS no vivi.lv.
2. `node --test` palaiž 6 testus. Ja kāds neiziet, publicēšana apstājas.
3. `build_site.py` sagatavo `_site` ar satura jaucējvērtību failu nosaukumos (gada kešs).
4. `wrangler deploy` publicē `_site`.

Atsevišķa darbplūsma `road.yml` ik pēc ~15 min ielādē ceļa stāvokli un satiksmes datus no transportdata.gov.lv un
ieraksta tos zarā `road-data` (sk. „Datu avoti” 1. daļā).

Galvenais zars ir aizsargāts: izmaiņas nonāk tajā tikai caur pull request.

**Slepenās vērtības** glabājas tikai GitHub Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` un
transportdata.gov.lv atslēgas `NPP_ROAD_KEY`, `NPP_TRAFFIC_KEY`, `NPP_SITES_KEY`. Kodā un vēsturē to nav.
Vienīgā atslēga kodā ir Web3Forms `access_key` (sk. 4. daļu).

## 4. Drošība

- Visi dati ir publiski (data.gov.lv, transportdata.gov.lv, CC0). Kontu nav, un lapa neglabā lietotāju datus serverī.
- HTTP drošības galvenes (`_headers`): HSTS, Content-Security-Policy, `X-Content-Type-Options`, `Referrer-Policy`.
  `security.txt` atrodas `/.well-known/`.
- Python kodu pēc katras izmaiņas pārbauda Bandit (`bandit.yml`, pull request un `main`).
- **Web3Forms `access_key` failā `app.js` ir apzināti atstāts kodā.** Lapas apakšā ir forma „Ieteikt uzlabojumu”, kas
  sūta ieteikumu uz lapas veidotājas e-pastu caur Web3Forms. Šī pakalpojuma atslēga ir paredzēta pārlūka kodam: tā
  ļauj tikai nosūtīt formu uz kontā jau iestatīto adresi. Ar to nevar nolasīt ziņojumus, mainīt kontu vai piekļūt
  citiem datiem, tāpēc tā nav slepena tādā nozīmē kā API tokens. Pārcelšana uz Worker slepeno mainīgo neko neaizsargātu:
  Worker tik un tā pieņemtu formu no jebkura apmeklētāja. Ļaunprātīgas izmantošanas risks ir surogātpasts. Pret to
  ir slēpts lauks robotiem, un, ja surogātpasts sāks nākt, atslēgu var atsaukt un nomainīt Web3Forms panelī. Lēmums
  pierakstīts projekta lēmumu žurnālā (2026-12-20, „Web3Forms access_key paliek app.js”).

## 5. Ierobežojumi

- **Nav reāllaika GPS.** Sadaļa „Šobrīd” rāda, kur transports ir pēc saraksta. Atvērtu reāllaika datu par reģionālajiem
  autobusiem nav.
- **Nav pilsētu transporta** (Rīgas Satiksme u. c.), tikai starppilsētu un vietējās nozīmes autobusi un Vivi vilcieni.
- **Apkalpojuma dati ir par tipisku nedēļu**, nevis svētku dienām. Vietas vērtējums ir par darbdienu.
- **Cloudflare bezmaksas plāna limiti:** Workers 100 000 pieprasījumu dienā, bet statisko failu
  pieprasījumi limitā neskaitās.
