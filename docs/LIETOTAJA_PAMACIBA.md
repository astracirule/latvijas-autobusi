# Lietotāja pamācība: brauc.online

https://brauc.online palīdz atrast, kā ar autobusu vai vilcienu nokļūt no vienas Latvijas vietas uz citu, arī ar
pārsēšanos un uz ciemiem, kur autobuss pienāk reizi nedēļā. Lapa ir latviski un angliski (poga **EN/LV** galvenē),
un tai ir gaišā un tumšā krāsu shēma (pēc ierīces iestatījuma).

## 1. Brauciena plānošana

1. Atver sadaļu **Plānot braucienu**.
2. Laukā **No** sāc rakstīt vietas nosaukumu un izvēlies to no saraksta. Garumzīmes var nerakstīt: „verene” atrod Vērenes.
   Poga **Mana atrašanās vieta** ieliek tuvāko pieturu. Atrašanās vieta paliek Tavā pārlūkā un netiek nekur sūtīta.
3. Laukā **Uz** izvēlies galamērķi.
4. Izvēlies datumu un laiku un to, vai tas ir **Izbraukt pēc** vai **Ierasties līdz**.
5. Spied **Meklēt braucienu**. Lapa parāda līdz 5 variantiem: laiku, pārsēšanās, kājām ejamos posmus un biļetes cenu.
   Ar **Rādīt agrākus variantus** un **Rādīt vēlākus variantus** var redzēt citus reisus.

Ja tajā dienā savienojuma nav, lapa parāda, kurās no tuvākajām 14 dienām tāds ir. Atvērtajā variantā ar **Kopīgot** braucienu var nosūtīt citam: saite
atver to pašu meklējumu un variantu. Virzienu var saglabāt ar
**Pievienot iecienītajiem**. Iecienītie glabājas Tavā pārlūkā un redzami formas augšā.

Citas sadaļas: **Šobrīd** rāda, kur pēc saraksta tagad ir autobusi un vilcieni (tas nav GPS). **Kur var aizbraukt**
rāda, kur var nokļūt noteiktā laikā. **Statistika** rāda apkalpojumu pa vietām un novadiem.

## 2. Vietas skats

1. Atver sadaļu **Vietas**.
2. Meklē pēc nosaukuma vai atlasi pēc **novada**, **atiešanu skaita darbdienā** un tā, vai var aizbraukt **līdz novada
   centram**. Sarakstu var kārtot pēc nosaukuma vai atiešanu skaita. Ja rezultātu ir vairāk par 50, spied **Rādīt vēl**.
3. Spied uz vietas. Atvērsies tās lapa (piem., https://brauc.online/#vieta/14410), kurā redzams:
   - cik reižu darbdienā, sestdienā un svētdienā no vietas atiet transports;
   - pirmā un pēdējā atiešana darbdienā;
   - vai darbdienā var būt novada centrā un Rīgā līdz 9:00 un atgriezties, izbraucot pēc 16:00;
   - ziņojumi, ko atstājuši citi apmeklētāji.
4. Poga **Plānot braucienu no šejienes** atver plānotāju, kurā vieta jau ir ielikta laukā **No**.

Krāsainais punkts pie atiešanu skaita rāda apkalpojuma līmeni: tumši zils (30 un vairāk atiešanu darbdienā), gaiši zils
(10–29), oranžs (3–9), sarkans (1–2 vai neviena). Skaitlis vienmēr ir blakus punktam.

## 3. Ziņojuma pievienošana

Ja saraksts neatbilst, pietura ir bojāta vai ir cita problēma, par to var ziņot vietas lapā.

1. Atver vietas lapu (sk. 2. daļu).
2. Sadaļā **Ziņot par problēmu** izvēlies veidu: *Saraksts neatbilst*, *Pietura vai nojume*, *Pieejamība*, *Drošība* vai *Cits*.
3. Laukā **Apraksts** uzraksti, kas noticis: 10–500 zīmes, bez saitēm.
4. Spied **Saglabāt ziņojumu**. Ziņojums uzreiz parādās sarakstā virs formas, un to redz visi apmeklētāji.

Neraksti vārdus, tālruņa numurus vai citus personas datus. Ziņojums ir publisks.

## 4. brauc.online pievienošana Claude (MCP)

Claude var atbildēt uz jautājumiem par vietām, novadiem un ziņojumiem, izmantojot brauc.online datus.

1. Atver https://claude.ai vai Claude lietotni datorā.
2. Atver **Settings → Connectors** un spied **Add custom connector**.
3. Laukā **Server URL** ieraksti `https://brauc.online/mcp`, laukā **Name** ieraksti `brauc.online`.
4. **Sign-in method** atstāj **No sign-in**. Papildu galvenes nevajag. Spied **Add**.
5. Pārbaudi, ka statuss ir **Connected** un redzami četri rīki: `meklet_vietu`, `novada_statistika`,
   `vietas_apkalpojums`, `vietas_zinojumi`.
6. Jaunā sarunā zem ievades lauka (**+**) pārliecinies, ka `brauc.online` ir ieslēgts, un uzdod jautājumu, piem.:
   - „Cik bieži no Vērenes atiet autobuss un vai var tikt uz Ogri līdz 9:00 un atpakaļ?”
   - „Kurā novadā lielākā daļa vietu, no kurām darbdienā nevar tikt uz novada centru?”
   - „Vai par Vērenes pieturu kāds ir ziņojis par problēmām?”
7. Pirmajā reizē Claude prasīs atļauju izmantot rīku. Izvēlies **Allow once** vai **Always allow**.

Team vai Enterprise kontā savienotāju vispirms pievieno organizācijas īpašnieks (**Organization settings → Connectors**).
Claude Code to pašu var izdarīt ar komandu `claude mcp add --transport http brauc https://brauc.online/mcp`.

![Claude atbild par Vērenes ziņojumiem ar brauc.online rīku](ekranuznemumi/1.png)

## 5. Ja kaut kas nestrādā

| Ko redzi | Ko darīt |
|---|---|
| Ziņojums netiek saglabāts, pie lauka ir sarkans teksts | Izlabo lauku, kā raksta paziņojums (izvēlies veidu, teksts 10–500 zīmes, bez saitēm), un saglabā vēlreiz. |
| „Par daudz ziņojumu īsā laikā” | Par vienu vietu 10 minūtēs var saglabāt ne vairāk kā 3 ziņojumus. Pagaidi 10 minūtes. |
| „Neizdevās ielādēt” vai „Servera kļūda” | Pārbaudi interneta savienojumu un spied **Mēģināt vēlreiz** vai pārlādē lapu. |
| „Vieta nav atrasta” | Saite var būt veca vai nepareiza. Atrodi vietu sadaļā **Vietas** pēc nosaukuma. |
| Plānotājs neatrod savienojumu | Pamēģini citu dienu vai laiku, vai tuvāku pieturu. Lapa rāda dienas, kad savienojums ir. Pilsētu transporta (Rīgas Satiksme u. c.) lapā nav. |
| Autobuss nebrauc, kā rādīts | Lapa rāda sarakstu, ne GPS. Kavējumus tā nezina. Ja saraksts neatbilst, atstāj ziņojumu vietas lapā. |
| Claude neizmanto brauc.online | Pārbaudi, ka savienotājs sarunā ir ieslēgts (**+**), un jautājumā nosauc vietu vai novadu. |
| Savienotājs nav **Connected** | Pārbaudi adresi `https://brauc.online/mcp` (bez atstarpēm, ar `https`), izdzēs savienotāju un pievieno vēlreiz. |

Par kļūdām lapā vari ziņot ar formu **Ieteikt uzlabojumu** lapas apakšā.
