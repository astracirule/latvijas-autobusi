// API testi: node --test tests/*.test.mjs   (Node 22.5+, vajag node:sqlite)
// D1 aizstāj vietējā SQLite ar tām pašām migrācijām un datiem (db_data.js → data/db_seed.sql).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { handle, parbaudit } from '../api.js';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const seedFile = path.join(R, 'data', 'db_seed.sql');
if (!existsSync(seedFile)) execFileSync(process.execPath, [path.join(R, 'db_data.js')], { stdio: 'inherit' });
const seed = readFileSync(seedFile, 'utf8');

function makeDb() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(path.join(R, 'migrations')).sort()) sql.exec(readFileSync(path.join(R, 'migrations', f), 'utf8'));
  sql.exec(seed);
  // tikpat, cik D1 API vajag api.js: prepare().bind().all()/first()/run(), batch()
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    all: async () => ({ results: sql.prepare(q).all(...args) }),
    first: async () => sql.prepare(q).get(...args) ?? null,
    run: async () => { const r = sql.prepare(q).run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { sql, DB: { prepare: q => stmt(q), batch: async list => Promise.all(list.map(s => s.all())) } };
}
const { sql, DB } = makeDb();
const env = { DB, ASSETS: { fetch: async () => new Response('fails', { status: 200 }) } };
const call = async (p, init) => { const r = await handle(new Request('https://brauc.online' + p, init), env); return { status: r.status, body: r.headers.get('Content-Type')?.includes('json') ? await r.json() : await r.text() }; };
const post = body => call('/api/zinojumi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const vereneId = sql.prepare("SELECT id FROM vietas WHERE nosaukums = 'Vērene'").get().id;

test('meta: datubāze aizpildīta', async () => {
  const { status, body } = await call('/api/meta');
  assert.equal(status, 200);
  assert.equal(body.skaits.novadi, 42);
  assert.ok(body.skaits.vietas > 5000);
  assert.match(body.meta.tipiska_nedela, /^\d{4}-\d{2}-\d{2}$/);
});

test('vietas: meklēšana bez garumzīmēm un atlase', async () => {
  const a = await call('/api/vietas?q=verene');
  assert.equal(a.status, 200);
  assert.ok(a.body.vietas.some(v => v.nosaukums === 'Vērene' && v.novads === 'Ogres nov.'));
  const ogre = sql.prepare("SELECT atvk FROM novadi WHERE nosaukums = 'Ogres nov.'").get().atvk;
  const b = await call(`/api/vietas?novads=${ogre}&centrs=no&kartot=reisi_daudz`);
  assert.ok(b.body.kopa > 0 && b.body.vietas.every(v => v.novads === 'Ogres nov.' && v.centrs_rezultats === 'no'));
  const r = b.body.vietas.map(v => v.reisi_darbdiena);
  assert.deepEqual(r, [...r].sort((x, y) => y - x));
  assert.equal((await call('/api/vietas?q=nekasnavtadsxyz')).body.kopa, 0);
});

test('vietas: nederīgi parametri → 400 ar paziņojumu', async () => {
  for (const q of ['limenis=x', 'centrs=varbut', 'novads=12', 'kartot=random', 'lapa=0', 'q=' + 'a'.repeat(61)]) {
    const { status, body } = await call('/api/vietas?' + q);
    assert.equal(status, 400, q);
    assert.ok(body.kluda && body.error, q);
  }
});

test('novadi: tie paši skaitļi kā statistikas kartītē', async () => {
  const { body } = await call('/api/novadi');
  assert.equal(body.novadi.length, 42);
  const k = body.novadi.find(n => n.nosaukums === 'Krāslavas nov.');
  // lapa: "Krāslavas nov. (Krāslava) / 157 / 123 · 78 %" (vietas pašā centrā neskaita)
  assert.equal(k.centrs, 'Krāslava');
  assert.ok(k.vertetas > 100 && k.nevar / k.vertetas > 0.6);
});

test('viena vieta: atrasta, nav atrasta, nederīgs ID', async () => {
  const a = await call('/api/vietas/' + vereneId);
  assert.equal(a.status, 200);
  assert.equal(a.body.vieta.novads, 'Ogres nov.');
  assert.equal(a.body.vieta.meklesana, undefined);
  assert.deepEqual(a.body.zinojumi, []);
  assert.equal((await call('/api/vietas/99999999')).status, 404);
  assert.equal((await call('/api/vietas/' + encodeURIComponent('a b;--'))).status, 400);
});

test('ziņojums: derīgs tiek saglabāts un redzams vietā', async () => {
  const { status, body } = await post({ vieta_id: vereneId, tips: 'saraksts', teksts: '  Autobuss 7:15 nepienāca jau otro dienu.  ' });
  assert.equal(status, 201);
  assert.equal(body.zinojums.teksts, 'Autobuss 7:15 nepienāca jau otro dienu.');
  const v = await call('/api/vietas/' + vereneId);
  assert.equal(v.body.zinojumi.length, 1);
  assert.equal(v.body.zinojumi[0].tips, 'saraksts');
});

test('ziņojums: nederīgi dati → 400 ar saprotamu paziņojumu', async () => {
  const cases = [
    [{ vieta_id: vereneId, tips: 'saraksts', teksts: 'īss' }, 'teksts_iss'],
    [{ vieta_id: vereneId, tips: 'saraksts', teksts: 'x'.repeat(501) }, 'teksts_gars'],
    [{ vieta_id: vereneId, tips: 'saraksts', teksts: '' }, 'teksts_tukss'],
    [{ vieta_id: vereneId, tips: 'reklama', teksts: 'Pietiekami garš teksts' }, 'tips_nederigs'],
    [{ vieta_id: vereneId, tips: 'cits', teksts: 'Skatieties https://piem.lv tur' }, 'teksts_saite'],
    [{ vieta_id: 'nav-tadas', tips: 'cits', teksts: 'Pietiekami garš teksts' }, 'vieta_nav_atrasta'],
    [{ tips: 'cits', teksts: 'Pietiekami garš teksts' }, 'vieta_nav'],
  ];
  for (const [b, kods] of cases) {
    const { status, body } = await post(b);
    assert.equal(status, 400, kods);
    assert.ok(body.kludas.some(e => e.kods === kods && e.kluda && e.error), kods + ': ' + JSON.stringify(body));
  }
  assert.equal((await post('{nav json')).status, 400);
  assert.equal((await call('/api/zinojumi', { method: 'POST', body: 'teksts' })).status, 415);
  assert.equal((await post({ vieta_id: vereneId, tips: 'cits', teksts: 'Pietiekami garš teksts', botcheck: true })).status, 400);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM zinojumi').get().n, 1); // neviens nederīgais nav saglabāts
});

test('ziņojums: pārāk daudz par vienu vietu → 429', async () => {
  const id = sql.prepare("SELECT id FROM vietas WHERE aktiva = 1 AND id <> ? LIMIT 1").get(vereneId).id;
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await post({ vieta_id: id, tips: 'pietura', teksts: `Bojāts soliņš pieturā nr. ${i}` })).status);
  assert.deepEqual(codes, [201, 201, 201, 429]);
});

test('datu atjaunošana nedzēš ziņojumus; vietu ar ziņojumiem nevar izdzēst', async () => {
  const before = sql.prepare('SELECT count(*) AS n FROM zinojumi').get().n;
  sql.exec(seed);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM zinojumi').get().n, before);
  assert.throws(() => sql.prepare('DELETE FROM vietas WHERE id = ?').run(vereneId), /FOREIGN KEY/);
});

test('maršruti: statiskie faili, nezināma adrese, nepareiza metode', async () => {
  assert.equal((await call('/index.html')).body, 'fails');
  assert.equal((await call('/api/nekas')).status, 404);
  assert.equal((await call('/api/zinojumi')).status, 405);
  assert.equal((await call('/api/vietas', { method: 'DELETE' })).status, 405);
});

test('parbaudit(): robežvērtības', () => {
  const ok = { vieta_id: '1', tips: 'cits' };
  assert.equal(parbaudit({ ...ok, teksts: 'x'.repeat(10) }).length, 0);
  assert.equal(parbaudit({ ...ok, teksts: 'x'.repeat(500) }).length, 0);
  assert.equal(parbaudit({ ...ok, teksts: 'x'.repeat(9) })[0].kods, 'teksts_iss');
});
