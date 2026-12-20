-- brauc.online datubāze (Cloudflare D1, SQLite). Tabulas novadi un vietas katru rītu aizpilda GitHub Actions
-- (build_data.py → db_data.js → data/db_seed.sql); zinojumi raksta lapas forma caur /api/zinojumi.
-- Ārējās atslēgas D1 pārbauda vienmēr (PRAGMA foreign_keys ir ieslēgts).

-- Datu kopas apraksts: nedēļa, pēc kuras rēķināts, avoti, atjaunošanas laiks
CREATE TABLE meta (
  atslega TEXT PRIMARY KEY,
  vertiba TEXT NOT NULL
);

-- Novadi un valstspilsētas (VARAM 2026, data.gov.lv ATR, CC0)
CREATE TABLE novadi (
  atvk TEXT PRIMARY KEY,                       -- ATVK kods, piem. '0001000' (Rīga)
  nosaukums TEXT NOT NULL UNIQUE,              -- 'Madonas nov.', 'Rīga'
  centrs TEXT NOT NULL,                        -- novada centrs, uz kuru rēķina „līdz 9:00 un atpakaļ”
  valstspilseta INTEGER NOT NULL DEFAULT 0 CHECK (valstspilseta IN (0, 1))
);

-- Vietas: vienāda nosaukuma pieturas līdz 1,5 km (autobusu un vilcienu GTFS, data.gov.lv, CC0)
CREATE TABLE vietas (
  id TEXT PRIMARY KEY,                         -- mazākais GTFS stop_id vietā (vilcieniem ar 'v:'), stabils starp dienām
  nosaukums TEXT NOT NULL,
  piebilde TEXT NOT NULL DEFAULT '',           -- biežākais maršruts, lai atšķirtu vienāda nosaukuma vietas
  novads_atvk TEXT REFERENCES novadi(atvk) ON DELETE RESTRICT,  -- NULL: vieta ārpus Latvijas
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  pieturas INTEGER NOT NULL CHECK (pieturas > 0),
  -- apkalpojums tipiskās nedēļas trešdienā, sestdienā, svētdienā (atiešanas jebkurā virzienā)
  reisi_darbdiena INTEGER NOT NULL DEFAULT 0,
  reisi_sestdiena INTEGER NOT NULL DEFAULT 0,
  reisi_svetdiena INTEGER NOT NULL DEFAULT 0,
  pirmais TEXT,                                -- 'HH:MM' pirmā atiešana darbdienā
  pedejais TEXT,
  limenis TEXT CHECK (limenis IN ('h', 'm', 'l', 'v', 'n')),  -- 30+, 10–29, 3–9, 1–2, 0 atiešanas darbdienā; NULL: tikai galapunkts, atiešanu nav
  -- vai darbdienā var ierasties sava novada centrā līdz 9:00 un atgriezties, izbraucot pēc 16:00
  centrs TEXT,
  centrs_rezultats TEXT CHECK (centrs_rezultats IN ('ok', 'out', 'back', 'no', 'centrs')),  -- 'centrs': vieta pašā centrā
  centrs_izbraukt TEXT,                        -- vēlākā izbraukšana, lai būtu centrā līdz 9:00
  centrs_majas TEXT,                           -- agrākā ierašanās mājās, izbraucot no centra pēc 16:00
  riga_rezultats TEXT CHECK (riga_rezultats IN ('ok', 'out', 'back', 'no', 'centrs')),
  riga_izbraukt TEXT,
  riga_majas TEXT,
  aktiva INTEGER NOT NULL DEFAULT 1 CHECK (aktiva IN (0, 1))  -- 0: vieta vairs nav sarakstos (nedzēš, jo uz to var atsaukties ziņojumi)
);
CREATE INDEX vietas_novads ON vietas(novads_atvk);
CREATE INDEX vietas_nosaukums ON vietas(nosaukums);

-- Lietotāju ziņojumi par vietu (lapas forma); vietu, uz kuru atsaucas ziņojums, nevar izdzēst
CREATE TABLE zinojumi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vieta_id TEXT NOT NULL REFERENCES vietas(id) ON DELETE RESTRICT,
  tips TEXT NOT NULL CHECK (tips IN ('saraksts', 'pietura', 'pieejamiba', 'drosiba', 'cits')),
  teksts TEXT NOT NULL CHECK (length(teksts) BETWEEN 10 AND 500),
  izveidots TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX zinojumi_vieta ON zinojumi(vieta_id, izveidots);
