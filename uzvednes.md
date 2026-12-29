# Uzvednes un MI kļūdas

brauc.online veidots sarunā ar Claude (Claude Code, VS Code). Šeit ir galvenās uzvednes pa posmiem, kā tās tika
uzrakstītas (pareizrakstība nav labota), un MI kļūdas, kas tika pamanītas un izlabotas. Pilna izmaiņu vēsture ir
`git log`. Uzvednes, kas attiecas uz citiem darbiem, un ceļi uz lokāliem failiem nav iekļauti.

## Kā strādāju

- Vienā uzvednē viens posms vai viena funkcija. Pēc katras izmaiņas Claude pārbaudīja lapu (testi, ekrānuzņēmumi
  telefonā un datorā, gaišā un tumšā shēma) un parādīja rezultātu, pirms publicēt.
- Publicē tikai pēc mana „iepušo”. No 20.12. galvenais zars ir aizsargāts: katrs posms ir atsevišķs zars un pull
  request, ko sapludinu es.
- Lēmumi un to iemesli tika pierakstīti lēmumu žurnālā, lai nākamajā sarunā MI neatgrieztos pie noraidītiem risinājumiem.

## Galvenās uzvednes

### Lapa un plānotājs (7.–9.12.)

| Datums | Uzvedne | Rezultāts |
|---|---|---|
| 7.12. | „Izveido mājas lapu, kur var balstoties uz šiem datiem https://data.gov.lv/dati/lv/dataset/autobusu-kustibas-saraksts-starppilsetu-un-vietejas-nozimes-marsrutos, plānot maršrutu braucieniem pa Latviju, tajā skaitā arī savienot reisus, lai nokļūtu mazāk populārās vietās. Iekļauj arī statistiku par Latvijas autobusu kustības sarakstiem” | Plānotājs ar pārsēšanos pārlūkā un statistika (8061719) |
| 7.12. | „pieliec katra brauciena cenu” | Biļešu cenas (53491f8, b2ec6c3) |
| 7.12. | „pārbaudi, vai lapa ir piekļūstama un vai tās dizains ir ērts lietošanā” | Pieejamības labojumi (41a020e) |
| 9.12. | „pievieno iespēju lietotājam at|aut piekļūt savai atrašanās vietai un by default laukam NO lapa tad atrod tuvāko pieturu lietotāja atrašanās vietai. Pievieno iespēju lietotājam atzīmēt favorītos iecienītākos maršrutus” | Atrašanās vieta un iecienītie (99f18a7) |
| 9.12. | „gribu pievienot iespēju, ka lietotājs var redzēt, kur konkrēti autobuss reāllaikā atrodas. Vai tas ir iespējams?” | Atbilde: atvērtu GPS datu nav; sadaļa „Šobrīd” pēc saraksta (c69924d) |

### Publicēšana un vilcieni (14.–17.12.)

| Datums | Uzvedne | Rezultāts |
|---|---|---|
| 14.12. | „vēlos pārcelt lapu no Github uz Claudflare ar Claudflare datubāzi, pēc tam lai uzlabotu lapas ātrdarbību, kas jādara?” | Cloudflare Workers un kešošana ar versijām (b1a5260–1e052e9) |
| 14.12. | „sāc ar Vivi vilcienu datu pievienošanu” | Vilcieni plānotājā (e6925a4) |
| 14.12. | „Izveido lapas nosaukumu - Pa Latviju ar sabiedrisko transportu un Autobusi tagad vietā ieliec Šobrīd” | 82aac8e |
| 16.12. | „pārbaudi cik droša ir šī vietne pēc OWASP https://brauc.online/” | Drošības galvenes, security.txt (bc8ecda, 835d171) |
| 16.12. | „gribu pārbaudīt pyton koda drošību lapai ar bandit, kas izveido atskaite.html kā rezultātu” | Bandit darbplūsma (e238293) |
| 17.12. | „…uzlabot Statistikas sadaļu tā, lai tā būtu aktuāla sabiedriskā transporta politikas veidotājiem un sniegtu atbildes par sabiedriskā transporta pārklājumu un norādītu uz vietām, kur pārklājums un biežums ir nepietiekams.” | Apkalpojuma līmenis un „līdz novada centram 9:00 un atpakaļ” (5d0b076, a65c21a) |

### Dizains un novadi (18.12.)

| Datums | Uzvedne | Rezultāts |
|---|---|---|
| 18.12. | „patīk nr.3 mierīgums un tīrība, 4 - maršruta izvēles iespējas un izkārtojums. 1 ļoti raibs, grūti orientēties, tas nepatīk. Jaunajam dizainam sākt ar gaišo un tumšo kā līdzvērtīgām.” | Jaunais dizains no prototipiem (c088b15, c00ceab, c342fc3) |
| 18.12. | „nolasi šeit https://data.gov.lv/dati/dataset/atr novadu centru robežas un izmanto tos statistikas sadaļā, kur tiek aprēķināts, cik vietās nevar tikt līdz novadu centram” | Novads pēc robežām (46e63e8) |
| 18.12. | „uzzīmē novadu robežas statistikas kartē” | fb56246 |

### Noslēguma darbs (20.12.)

Datubāze, API, vietu skati un MCP serveris no lapas noņemti 29.12. („Noņem MCP serveri un D1 datubāzi…”). Kods ir
vēsturē (5f88017), ekrānuzņēmumi mapē `docs/ekranuznemumi`.

| Posms | Uzvedne | Rezultāts |
|---|---|---|
| Plāns | „Nolasi „Nosleguma_darba_prasibas.docx” un sagatavo veicamo darbu sarakstu, lai aizpildītu šo darbu par latvijas sabiedriskā transporta vietni brauc.online” | Darbu saraksts pa posmiem pret prasībām O1–O7 un V1–V10 |
| 1. Datubāze | „jā, sāc ar D1 datubāzi” | D1 ar tabulām novadi, vietas, zinojumi; aprēķini kopīgā `stats_core.js` (8a55f10, f988025) |
| 2. API | „turpini ar 2.posmu” | `/api/*` un datu pārbaude serverī, 11 testi (4ffbf58) |
| 3. Skati | „turpini ar 3.posmu” | Vietu saraksts, vietas skats, ziņojumu forma (5cc8cca) |
| 4. MCP | „turpini ar 4.posmu” | `/mcp` ar četriem lasīšanas rīkiem, 7 testi (f55f219) |
| 4. MCP | „sapludināts, iedod instrukcijas ar MCP servera izveidi” | Savienotāja pievienošana Claude pa soļiem |
| 5. Apraksti | „…turpini ar 5.posmu” | Šis fails, tehniskais apraksts, lietotāja pamācība, README |

## MI kļūdas

### 1. Vērene „piederēja” Aizkrauklei

- **Kas bija nepareizi:** statistikā „vai var aizbraukt līdz novada centram” MI par vietas novada centru ņēma tuvāko
  centru taisnā līnijā. Vērene ir Ogres novadā, bet tika vērtēta pret Aizkraukli. Tāpat kļūdījās citas vietas pie
  novadu robežām.
- **Kā pamanīju:** novadu robežas (VARAM 2026, data.gov.lv) parādīja, ka vietu novadi neatbilst tam, ko rādīja
  statistika.
- **Kā izlaboju:** novadu nosaka, pārbaudot, kurā novada daudzstūrī vieta atrodas (46e63e8). Vietu, no kurām nevar
  aizbraukt uz centru, skaits mainījās no 2006 (39 %) uz 1943 (38 %).

### 2. Kartē nebija redzama Latgale

- **Kas bija nepareizi:** statistikas kartes mērogs bija aprēķināts 220 km augstumam, bet Latvija pēc novadu robežām
  ir 443 × 267 km. Latgales malas tika nogrieztas.
- **Kā pamanīju:** ekrānuzņēmumā, kad kartē tika uzzīmētas novadu robežas, robežas aizgāja aiz kartes malas.
- **Kā izlaboju:** visas statistikas kartes ietilpina pēc Latvijas robežu apjoma (`fitLV`, fb56246). Tajā pašā commit izlabots, ka,
  pārslēdzot tumšo shēmu, kartes punkti palika vecajās krāsās.

### 3. Komercreisi rādīti kā bezmaksas

- **Kas bija nepareizi:** datu kopā komercreisiem (numurs sākas ar „K”, piem. Lux Express) cena ir 0,00 €. MI to rādīja
  kā bezmaksas biļeti, un šādi varianti tika atzīmēti kā lētākie.
- **Kā pamanīju:** plānotāja rezultātos komercreisiem bija 0,00 € biļete. Bezmaksas starppilsētu autobusu nav, tātad
  dati nozīmē ko citu: datu kopā šim pārvadātājam cena nav ievadīta.
- **Kā izlaboju:** 0,00 € netiek ielikts cenu datos; lapa raksta „cena nav norādīta” un šādus variantus neatzīmē kā
  lētākos (b2ec6c3).

### 4. Datubāzē bija 2 „vājas” vietas vairāk nekā lapā

- **Kas bija nepareizi:** pārnesot statistiku uz datubāzi, MI divām vietām, kurās transports tikai pienāk, bet neatiet
  (galapunktiem), ierakstīja līmeni „0 atiešanu”. Datubāzē bija 1321 vāji apkalpota vieta, lapā 1319.
- **Kā pamanīju:** Node testā salīdzināju datubāzes skaitļus ar statistikas kartītes skaitļiem. Tiem jābūt vienādiem.
- **Kā izlaboju:** šādām vietām līmenis ir `NULL` („tikai galapunkts”). Tagad tests pārbauda, ka API un lapas skaitļi
  sakrīt (f988025).

### 5. MCP rīki rakstīja „Atrastas 1 vietas”

- **Kas bija nepareizi:** MCP rīku teksti izmantoja vienu skaitļa formu visiem skaitļiem: „Atrastas 1 vietas”,
  „161 vietas ar sabiedrisko transportu”. Latviski skaitļiem, kas beidzas ar 1 (izņemot 11), vajag vienskaitli.
- **Kā pamanīju:** pirms publicēšanas izlasīju, ko rīki atgriež Claude, ne tikai to, ka testi iziet.
- **Kā izlaboju:** funkcija `sk()` izvēlas formu („1 vieta”, „161 vieta”, „11 vietas”) visos rīku tekstos (f55f219).

### 6. Telefonā teksts uzgūlās virsū skaitlim

- **Kas bija nepareizi:** vietu sarakstā garš maršruta nosaukums (piem. „Alūksne-Korneti-Jaunlaicene-Korneti-Alūksne”)
  nevarēja pāriet jaunā rindā un uzgūlās virsū atiešanu skaitam.
- **Kā pamanīju:** ekrānuzņēmumā 390 px platumā (telefons).
- **Kā izlaboju:** rinda drīkst pārnest skaitli zem nosaukuma, un garus vārdus drīkst lauzt (5cc8cca).

### Ne katra kļūda ir kļūda: viltus trauksme

Pārbaudot publicēto MCP serveri ar `curl`, rīks atbildēja „Vieta „V�rene” nav atrasta”. Izskatījās pēc kļūdas serverī.
Atbildē bija redzams, ka „ē” jau pieprasījumā bija sabojāts: Windows komandrinda `curl` sūtīja tekstu nepareizā
kodējumā. Nosūtot to pašu pieprasījumu no UTF-8 faila, rīks atrada Vēreni. Serveris nebija jālabo. Secinājums: pirms
labot kodu, pārbaudi, vai kļūda nav testa rīkā.
