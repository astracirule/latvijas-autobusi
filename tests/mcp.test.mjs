// MCP servera testi (mcp.js caur api.js handle): node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../api.js';
import { makeDb } from './d1.mjs';

const { sql, DB } = makeDb();
const env = { DB, ASSETS: { fetch: async () => new Response('fails') } };
const req = (body, init = {}) => handle(new Request('https://brauc.online/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: typeof body === 'string' ? body : JSON.stringify(body), ...init }), env);
let n = 0;
const rpc = async (method, params) => (await (await req({ jsonrpc: '2.0', id: ++n, method, params })).json());
const tool = async (name, args) => { const r = await rpc('tools/call', { name, arguments: args }); assert.ok(r.result, JSON.stringify(r)); return { ...r.result, text: r.result.content[0].text }; };
const verene = sql.prepare("SELECT * FROM vietas WHERE nosaukums = 'Vērene'").get();

test('initialize, ping, paziņojums', async () => {
  const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(r.result.protocolVersion, '2025-06-18');
  assert.equal(r.result.serverInfo.name, 'brauc-online');
  assert.ok(r.result.capabilities.tools);
  assert.equal((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  assert.deepEqual((await rpc('ping')).result, {});
  const p = await req({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(p.status, 202);
});

test('tools/list: 4 lasīšanas rīki ar „kad lietot” un „nav atrasts”', async () => {
  const { tools } = (await rpc('tools/list')).result;
  assert.deepEqual(tools.map(t => t.name), ['meklet_vietu', 'vietas_apkalpojums', 'novada_statistika', 'vietas_zinojumi']);
  for (const t of tools) {
    assert.match(t.description, /^Lieto, kad/);
    assert.match(t.description, /nav/);
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.inputSchema.type, 'object');
  }
});

test('meklet_vietu: atrod bez garumzīmēm, pasaka, ja nav', async () => {
  const a = await tool('meklet_vietu', { nosaukums: 'verene' });
  assert.equal(a.isError, false);
  assert.match(a.text, new RegExp(`ID ${verene.id}: Vērene .*Ogres nov\\.`));
  const b = await tool('meklet_vietu', { nosaukums: 'kalns', novads: 'Ogres novads' });
  assert.ok(b.structuredContent.vietas.length && b.structuredContent.vietas.every(v => v.novads === 'Ogres nov.'));
  const c = await tool('meklet_vietu', { nosaukums: 'Atlantīda' });
  assert.equal(c.isError, false);
  assert.match(c.text, /nav atrasta/);
  assert.match((await tool('meklet_vietu', { nosaukums: 'kalns', novads: 'Narnija' })).text, /nav atrasts/);
});

test('vietas_apkalpojums: pēc nosaukuma un ID; vairākas vietas; nav atrasta', async () => {
  for (const vieta of ['Vērene', verene.id]) {
    const r = await tool('vietas_apkalpojums', { vieta });
    assert.match(r.text, /^Vērene/);
    assert.match(r.text, new RegExp(`darbdienā ${verene.reisi_darbdiena}, sestdienā ${verene.reisi_sestdiena}`));
    assert.match(r.text, /Novada centrs Ogre/);
    assert.equal(r.structuredContent.vieta.centrs_rezultats, verene.centrs_rezultats);
  }
  const dup = sql.prepare('SELECT nosaukums FROM vietas WHERE aktiva = 1 GROUP BY meklesana HAVING count(*) > 1 LIMIT 1').get().nosaukums;
  assert.match((await tool('vietas_apkalpojums', { vieta: dup })).text, /vairākas vietas/);
  assert.match((await tool('vietas_apkalpojums', { vieta: 'Atlantīda' })).text, /nav atrasta/);
});

test('novada_statistika: novads, visa Latvija, nav atrasts — tie paši skaitļi kā /api/novadi', async () => {
  const api = (await (await handle(new Request('https://brauc.online/api/novadi'), env)).json()).novadi;
  const kr = api.find(x => x.nosaukums === 'Krāslavas nov.');
  for (const novads of ['Krāslava', 'Krāslavas novads', 'kraslavas nov.']) {
    const r = await tool('novada_statistika', { novads });
    assert.equal(r.structuredContent.novads.nevar, kr.nevar, novads);
    assert.match(r.text, new RegExp(`^Krāslavas nov\\..*No ${kr.vertetas} vērtētajām vietām ${kr.nevar} `));
  }
  const lv = await tool('novada_statistika', {});
  assert.equal(lv.structuredContent.novadi.length, 42);
  assert.equal(lv.structuredContent.latvija.nevar, api.reduce((s, x) => s + x.nevar, 0));
  assert.match((await tool('novada_statistika', { novads: 'Atlantīda' })).text, /nav atrasts/);
});

test('vietas_zinojumi: nav → pievieno lapā → redz jauno', async () => {
  assert.match((await tool('vietas_zinojumi', { vieta: 'Vērene' })).text, /ziņojumu nav/);
  const p = await handle(new Request('https://brauc.online/api/zinojumi', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vieta_id: verene.id, tips: 'pietura', teksts: 'Nojumei izsists stikls, sēdēt nevar.' }) }), env);
  assert.equal(p.status, 201);
  const r = await tool('vietas_zinojumi', { vieta: verene.id, skaits: 5 });
  assert.match(r.text, /: 1\.\n- .* · Pietura vai nojume: Nojumei izsists stikls/);
  assert.equal(r.structuredContent.kopa, 1);
  assert.match((await tool('vietas_apkalpojums', { vieta: verene.id })).text, /Ziņojumi par vietu: 1/);
});

test('kļūdas: argumenti, rīks, metode, JSON, HTTP metode', async () => {
  const a = await tool('vietas_zinojumi', { vieta: 'Vērene', skaits: 50 });
  assert.equal(a.isError, true);
  assert.match(a.text, /no 1 līdz 20/);
  assert.equal((await tool('vietas_apkalpojums', {})).isError, true);
  assert.equal((await tool('meklet_vietu', { nosaukums: 'a' })).isError, true);
  assert.equal((await rpc('tools/call', { name: 'dzest_visu', arguments: {} })).error.code, -32602);
  assert.equal((await rpc('resources/list')).error.code, -32601);
  const bad = await req('{nav json');
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, -32700);
  const g = await handle(new Request('https://brauc.online/mcp'), env);
  assert.equal(g.status, 405);
  const batch = await (await req([{ jsonrpc: '2.0', id: 'a', method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }])).json();
  assert.deepEqual(batch, [{ jsonrpc: '2.0', id: 'a', result: {} }]);
});
