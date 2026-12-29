// Datu, maršrutu dzinēja un statistikas pārbaude pirms publicēšanas: node --test tests/*.test.mjs
// Lieto tos pašus data/*.json un to pašu kodu, ko lapa; ja kāds tests neiziet, GitHub Actions lapu nepublicē.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { makeEngine, unpackNetwork } = require('../engine.js');
const C = require('../stats_core.js');
const read = f => JSON.parse(readFileSync(new URL('../data/' + f, import.meta.url), 'utf8'));

const N = unpackNetwork(read('network.json')), E = makeEngine(N), ST = read('stats.json');
const T = C.decodeNovadi(read('novadi.json'));
const utc = s => Date.UTC(...s.split('-').map((x, i) => (i === 1 ? x - 1 : +x)));
const w0 = Math.round((utc(ST.week) - utc(N.start)) / 864e5); // tipiskās nedēļas pirmdiena (kā app.js)
const S = C.makeStats(N, E, w0), sv = S.serviceLevels('all');
const near = S.centreAccess(sv.rows, sv.day, 'all', false, T);
const place = n => N.places.find(p => p.n === n);

test('dati: vietu, reisu un dienu skaits ir ticams, ir gan autobusi, gan vilcieni', () => {
  assert.ok(N.places.length > 5000, `vietas ${N.places.length}`);
  assert.ok(E.trips.length > 5000, `reisi ${E.trips.length}`);
  assert.ok(N.days >= 14, `dienas ${N.days}`);
  assert.ok(N.routes.some(r => r[3] === 2) && N.routes.some(r => r[3] !== 2));
  assert.ok(w0 >= 0 && w0 + 6 < N.days, `tipiskā nedēļa ${ST.week}`);
});

test('nosaukumi: saīsinājumu AO un SAO nav ne vietās, ne maršrutos, ne statistikā', () => {
  const bad = /\bS?AO\b/;
  assert.deepEqual(N.places.flat().map(p => `${p.n} ${p.h || ''}`).filter(n => bad.test(n)), []);
  assert.deepEqual(N.routes.map(r => r[1]).filter(n => bad.test(n)), []);
  assert.ok(!bad.test(JSON.stringify(ST)));
});

test('novadi: 42 teritorijas, katrai ir centrs, un centrs ir atrodams datos', () => {
  assert.equal(T.length, 42);
  const found = new Set(S.centreReach(sv.day, '').map(c => c.name));
  for (const m of T) assert.ok(m.c && found.has(m.c), `${m.n}: centrs ${m.c}`);
});

test('novadi: Vērene ir Ogres novadā (pēc robežām, nevis tuvākā centra)', () => {
  const s = N.places.find(p => p.n === 'Vērene').s[0];
  assert.equal(C.muniOf(T, E.lat[s], E.lon[s]).n, 'Ogres nov.');
});

test('statistika: līmenis atbilst atiešanu skaitam, vērtējumi ir visi četri', () => {
  assert.ok(sv.rows.length > 5000 && sv.rows.length <= N.places.length);
  for (const r of sv.rows) assert.equal(r.lv, C.SV_LIM.find(x => r.wd >= x[1])[0]);
  assert.deepEqual([...new Set(near.map(r => r.k))].sort(), ['back', 'no', 'ok', 'out']);
  const bad = near.filter(r => r.k !== 'ok').length / near.length;
  assert.ok(bad > 0.1 && bad < 0.7, `nevar turp un atpakaļ: ${(bad * 100).toFixed(0)} %`);
});

test('maršruti: Rīga–Liepāja darbdienā, „Izbraukt pēc” un „Ierasties līdz”', () => {
  const q = { day: sv.day, origins: place('Rīgas autoosta').s, targets: place('Liepājas autoosta').s };
  const a = E.plan({ ...q, t0: 480 }), b = E.planArr({ ...q, tA: 1080 });
  assert.ok(a.length && b.length);
  for (const j of a) assert.ok(j.dep >= 480 && j.arr > j.dep, `${j.dep}–${j.arr}`);
  for (const j of b) assert.ok(j.arr <= 1080 && j.arr > j.dep, `${j.dep}–${j.arr}`);
});
