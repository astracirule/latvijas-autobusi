/* Datubāzes dati: novadi, vietas un meta → data/db_seed.sql (palaiž GitHub Actions pēc build_data.py, pēc tam
   `wrangler d1 execute brauc --remote --file data/db_seed.sql`). Apkalpojumu un „līdz novada centram 9:00 un atpakaļ”
   rēķina ar to pašu kodu, ko lapa (engine.js, stats_core.js), lai lapa un MCP serveris rādītu vienādus skaitļus.
   Ziņojumus (tabula zinojumi) šis skripts neaiztiek: vietas atjauno ar UPSERT, nevis dzēš.
   Lietošana: node db_data.js [mape ar network.json u.c., noklusēti data] */
const fs = require('fs'), path = require('path');
const { makeEngine, unpackNetwork } = require('./engine.js');
const C = require('./stats_core.js');

const dir = process.argv[2] || path.join(__dirname, 'data');
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const N = unpackNetwork(read('network.json')), ST = read('stats.json'), ids = read('vietas_ids.json');
const T = C.decodeNovadi(read('novadi.json'));
if (ids.length !== N.places.length) throw new Error(`vietas_ids.json (${ids.length}) neatbilst network.json vietām (${N.places.length})`);

const E = makeEngine(N), utc = s => Date.UTC(...s.split('-').map((x, i) => (i === 1 ? x - 1 : +x)));
const w0 = Math.round((utc(ST.week) - utc(N.start)) / 864e5); // tipiskās nedēļas pirmdiena (kā app.js)
const S = C.makeStats(N, E, w0);
const sv = S.serviceLevels('all');
const near = new Map(S.centreAccess(sv.rows, sv.day, 'all', false, T).map(r => [r.p, r]));
const riga = new Map(S.centreAccess(sv.rows, sv.day, 'all', true, T).map(r => [r.p, r]));
const svBy = new Map(sv.rows.map(r => [r.p, r]));
const centres = new Set(S.centreReach(sv.day, '').map(c => c.name));

// meklēšanai: bez garumzīmēm un mazajiem burtiem, kā app.js norm()
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const hm = m => (m == null ? null : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const q = v => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const dayIso = d => new Date(utc(N.start) + d * 864e5).toISOString().slice(0, 10);

// rindas — tikai SQL vērtības; centreAccess izlaiž vietas pašā centrā, tās atzīmē ar 'centrs'
const muniBy = new Map(T.map(m => [m.n, m]));
const atvk = new Map(read('novadi.json').items.map(it => [it.n, it.c]));
const vietas = N.places.map((pl, p) => {
  const s0 = pl.s[0], m = C.muniOf(T, E.lat[s0], E.lon[s0]), r = svBy.get(p);
  const a = near.get(p), b = riga.get(p);
  const inNear = !a && r && m && centres.has(m.c), inRiga = !b && r && m && centres.has('Rīga');
  return [ids[p], pl.n, pl.h || '', m ? atvk.get(m.n) : null, +E.lat[s0].toFixed(5), +E.lon[s0].toFixed(5), pl.s.length,
    r ? r.wd : 0, r ? r.sa : 0, r ? r.su : 0, r ? hm(r.first) : null, r ? hm(r.last) : null, r ? r.lv : null,
    m ? m.c : null, a ? a.k : inNear ? 'centrs' : null, a ? hm(a.o) : null, a ? hm(a.h) : null,
    b ? b.k : inRiga ? 'centrs' : null, b ? hm(b.o) : null, b ? hm(b.h) : null, 1, norm(pl.n)];
});
const VC = ['id', 'nosaukums', 'piebilde', 'novads_atvk', 'lat', 'lon', 'pieturas', 'reisi_darbdiena', 'reisi_sestdiena', 'reisi_svetdiena',
  'pirmais', 'pedejais', 'limenis', 'centrs', 'centrs_rezultats', 'centrs_izbraukt', 'centrs_majas', 'riga_rezultats', 'riga_izbraukt', 'riga_majas', 'aktiva', 'meklesana'];

const out = ['-- ģenerēts ar db_data.js; neveidot ar roku'];
const upsert = (table, cols, key, rows, per = 200) => {
  const set = cols.filter(c => c !== key).map(c => `${c} = excluded.${c}`).join(', ');
  for (let i = 0; i < rows.length; i += per)
    out.push(`INSERT INTO ${table} (${cols.join(', ')}) VALUES\n${rows.slice(i, i + per).map(r => `(${r.map(q).join(', ')})`).join(',\n')}\nON CONFLICT(${key}) DO UPDATE SET ${set};`);
};
upsert('meta', ['atslega', 'vertiba'], 'atslega', [
  ['dati_no', N.start], ['dati_dienas', String(N.days)], ['tipiska_nedela', ST.week], ['darbdiena', dayIso(sv.day)],
  ['atjaunots', N.built || new Date().toISOString()],
  ['avoti', 'data.gov.lv: autobusu un vilcienu GTFS (ATD, vivi.lv), administratīvās teritorijas (VARAM 2026); licence CC0']]);
upsert('novadi', ['atvk', 'nosaukums', 'centrs', 'valstspilseta'], 'atvk',
  T.map(m => [atvk.get(m.n), m.n, m.c, m.n.endsWith(' nov.') ? 0 : 1]));
out.push('UPDATE vietas SET aktiva = 0;'); // vietas, kuru vairs nav datos, paliek (uz tām var atsaukties ziņojumi)
upsert('vietas', VC, 'id', vietas);
fs.writeFileSync(path.join(dir, 'db_seed.sql'), out.join('\n') + '\n');

const by = k => vietas.filter(v => v[14] === k).length;
console.error(`db_seed.sql: novadi ${T.length}, vietas ${vietas.length} (bez novada ${vietas.filter(v => !v[3]).length}); ` +
  `novada centrs ok ${by('ok')}, out ${by('out')}, back ${by('back')}, no ${by('no')}, centrā ${by('centrs')}; ` +
  `${(fs.statSync(path.join(dir, 'db_seed.sql')).size / 1024).toFixed(0)} KB`);
if (!muniBy.size || T.some(m => !m.c)) throw new Error('novadam nav centra (MUNI_C)');
