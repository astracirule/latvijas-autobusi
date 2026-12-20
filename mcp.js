/* brauc.online MCP serveris: POST https://brauc.online/mcp (Streamable HTTP, bez sesijām, atbildes JSON).
   JSON-RPC 2.0 metodes: initialize, ping, tools/list, tools/call (+ paziņojumi bez atbildes).
   Visi rīki tikai lasa D1 datubāzi (tās pašas tabulas, ko /api/* un lapa); rakstīt var tikai lapas forma.
   Dati ir publiski un serveris neko nemaina, tāpēc nav autentifikācijas, sesiju un Origin saraksta. */

import { norm } from './api.js';

const VERSIJAS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVERIS = { name: 'brauc-online', title: 'Pa Latviju ar sabiedrisko transportu', version: '1.0.0' };
const LAPA = 'https://brauc.online';
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const ID_RE = /^[\w:.-]{1,40}$/;

const TIPI = { saraksts: 'Saraksts neatbilst', pietura: 'Pietura vai nojume', pieejamiba: 'Pieejamība', drosiba: 'Drošība', cits: 'Cits' };
const CA = { ok: 'turp un atpakaļ', out: 'tikai turp', back: 'tikai atpakaļ', no: 'ne turp, ne atpakaļ' };
const LIM = { h: '30 un vairāk', m: '10–29', l: '3–9', v: '1–2', n: 'nav' };

// latviešu skaitļa forma: 1, 21, 161 vieta; 11, 12, 5 vietas
const sk = (n, viens, daudz) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? viens : daudz}`;
const datums = d => d ? d.split('-').reverse().join('.') : d;
const pct = (a, b) => b ? `${Math.round(100 * a / b)} %` : '–';
const laiks = s => new Intl.DateTimeFormat('lv', { timeZone: 'Europe/Riga', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s));
const vNos = v => `${v.nosaukums}${v.piebilde ? ` (${v.piebilde})` : ''}, ${v.novads || 'ārpus Latvijas'}`;
const esc = s => s.replace(/[\\%_]/g, c => '\\' + c);

class Kluda extends Error {} // nederīgi rīka argumenti → rezultāts ar isError, lai modelis var izlabot

const ROKAS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const RIKI = [
  {
    name: 'meklet_vietu',
    title: 'Meklēt vietu',
    description: 'Lieto, kad lietotājs nosauc ciemu, pieturu vai citu vietu Latvijā un vajag atrast, kura tā ir: atgriež līdz 15 vietām ar ID, novadu un atiešanu skaitu darbdienā. ' +
      'Lieto arī, lai iegūtu vietas ID pirms vietas_apkalpojums vai vietas_zinojumi, ja nosaukums ir neskaidrs vai tādu vietu ir vairākas. Garumzīmes var nerakstīt. ' +
      'Ja nekas nav atrasts, rīks to pasaka.',
    inputSchema: {
      type: 'object',
      properties: {
        nosaukums: { type: 'string', minLength: 2, maxLength: 60, description: 'Vietas nosaukums vai tā daļa, piem. "Vērene" vai "kalns".' },
        novads: { type: 'string', maxLength: 40, description: 'Neobligāti: novads vai valstspilsēta, kurā meklēt, piem. "Ogres" vai "Rīga".' },
      },
      required: ['nosaukums'],
      additionalProperties: false,
    },
    annotations: { title: 'Meklēt vietu', ...ROKAS },
  },
  {
    name: 'vietas_apkalpojums',
    title: 'Vietas apkalpojums',
    description: 'Lieto, kad jautā, cik bieži no konkrētas vietas atiet autobuss vai vilciens, kad ir pirmā un pēdējā atiešana, vai no tās darbdienā var aizbraukt uz sava novada centru vai Rīgu līdz 9:00 un atgriezties pēc 16:00. ' +
      'Dati ir par tipisko saraksta nedēļu, nevis par šodienas kavējumiem; braucienu ar pārsēšanos plāno lapā. ' +
      'Dod vietas ID vai precīzu nosaukumu; ja nosaukumam atbilst vairākas vietas, rīks tās uzskaita. Ja vietas nav, rīks to pasaka.',
    inputSchema: {
      type: 'object',
      properties: { vieta: { type: 'string', minLength: 1, maxLength: 60, description: 'Vietas ID no meklet_vietu (piem. "14410") vai nosaukums (piem. "Vērene").' } },
      required: ['vieta'],
      additionalProperties: false,
    },
    annotations: { title: 'Vietas apkalpojums', ...ROKAS },
  },
  {
    name: 'novada_statistika',
    title: 'Novada statistika',
    description: 'Lieto, kad jautā par novadu vai visu Latviju kopumā: cik vietās ir sabiedriskais transports un cik no tām darbdienā nevar nokļūt novada centrā līdz 9:00 un atgriezties pēc 16:00. ' +
      'Bez novada atgriež Latvijas kopsummu un visus 42 novadus un valstspilsētas. Ja novads nav atrasts, rīks to pasaka.',
    inputSchema: {
      type: 'object',
      properties: { novads: { type: 'string', maxLength: 40, description: 'Neobligāti: novads vai valstspilsēta, piem. "Krāslavas novads", "Krāslava" vai "Jūrmala". Bez tā — visa Latvija.' } },
      additionalProperties: false,
    },
    annotations: { title: 'Novada statistika', ...ROKAS },
  },
  {
    name: 'vietas_zinojumi',
    title: 'Vietas ziņojumi',
    description: 'Lieto, kad jautā, vai cilvēki ir ziņojuši par problēmām konkrētā vietā (neatbilstošs saraksts, pietura, pieejamība, drošība): atgriež jaunākos ziņojumus, ko apmeklētāji atstājuši brauc.online lapā. ' +
      'Dati mainās uzreiz, kad lapā pievieno ziņojumu. Ja ziņojumu nav vai vietas nav, rīks to pasaka.',
    inputSchema: {
      type: 'object',
      properties: {
        vieta: { type: 'string', minLength: 1, maxLength: 60, description: 'Vietas ID no meklet_vietu vai nosaukums.' },
        skaits: { type: 'integer', minimum: 1, maximum: 20, default: 10, description: 'Cik jaunākos ziņojumus rādīt (1–20).' },
      },
      required: ['vieta'],
      additionalProperties: false,
    },
    annotations: { title: 'Vietas ziņojumi', ...ROKAS },
  },
];

function teksts(args, k, max, obligats) {
  const v = args[k];
  if (v == null || v === '') { if (obligats) throw new Kluda(`Trūkst parametra "${k}".`); return ''; }
  if (typeof v !== 'string') throw new Kluda(`Parametram "${k}" jābūt tekstam.`);
  const s = v.trim();
  if (obligats && !s) throw new Kluda(`Parametrs "${k}" ir tukšs.`);
  if (s.length > max) throw new Kluda(`Parametrs "${k}" ir par garu (līdz ${max} zīmēm).`);
  return s;
}

// novads pēc nosaukuma: "Krāslavas novads", "Krāslava", "kraslavas nov." → Krāslavas nov.
async function atrastNovadu(env, s) {
  const q = norm(s).replace(/\s*(novads|nov\.?)$/, '').trim();
  if (!q) throw new Kluda('Norādi novada nosaukumu.');
  const { results } = await env.DB.prepare('SELECT atvk, nosaukums, centrs FROM novadi ORDER BY nosaukums').all();
  const nos = n => norm(n.nosaukums).replace(/\s*nov\.$/, '');
  const prec = results.filter(n => nos(n) === q);
  if (prec.length) return { novads: prec[0] };
  const sak = results.filter(n => nos(n).startsWith(q) || q.startsWith(nos(n).slice(0, -1)) && q.length >= 4);
  if (sak.length === 1) return { novads: sak[0] };
  if (sak.length > 1) return { teksts: `Nosaukumam „${s}” atbilst vairāki novadi: ${sak.map(n => n.nosaukums).join(', ')}. Precizē.` };
  return { teksts: `Novads „${s}” nav atrasts. Latvijā ir 42 novadi un valstspilsētas, piem. ${results.slice(0, 4).map(n => n.nosaukums).join(', ')}; visu sarakstu dod novada_statistika bez parametra.` };
}

// vieta pēc ID vai nosaukuma → { vieta } vai { teksts } (nav atrasta / vairākas)
async function atrastVietu(env, s) {
  const sel = `SELECT v.*, n.nosaukums AS novads FROM vietas v LEFT JOIN novadi n ON n.atvk = v.novads_atvk`;
  if (ID_RE.test(s)) {
    const v = await env.DB.prepare(`${sel} WHERE v.id = ?`).bind(s).first();
    if (v) return { vieta: v };
  }
  const q = norm(s);
  let { results } = await env.DB.prepare(`${sel} WHERE v.aktiva = 1 AND v.meklesana = ? ORDER BY v.reisi_darbdiena DESC LIMIT 11`).bind(q).all();
  if (!results.length) ({ results } = await env.DB.prepare(`${sel} WHERE v.aktiva = 1 AND v.meklesana LIKE ? ESCAPE '\\' ORDER BY v.nosaukums LIMIT 11`).bind(`%${esc(q)}%`).all());
  if (results.length === 1) return { vieta: results[0] };
  if (!results.length) return { teksts: `Vieta „${s}” nav atrasta brauc.online datos (tikai vietas, kur pietur sabiedriskais transports). Pārbaudi nosaukumu vai meklē ar meklet_vietu pēc daļas no tā.` };
  return { teksts: `Nosaukumam „${s}” atbilst vairākas vietas — izsauc vēlreiz ar vajadzīgās vietas ID:\n` +
    results.slice(0, 10).map(v => `- ID ${v.id}: ${vNos(v)}, ${sk(v.reisi_darbdiena, 'atiešana', 'atiešanas')} darbdienā`).join('\n') + (results.length > 10 ? '\n- … un vēl. Precizē ar meklet_vietu.' : '') };
}

const nedela = async env => (await env.DB.prepare("SELECT vertiba FROM meta WHERE atslega = 'tipiska_nedela'").first())?.vertiba;

async function meklet(env, a) {
  const nos = teksts(a, 'nosaukums', 60, true), nov = teksts(a, 'novads', 40, false);
  if (nos.length < 2) throw new Kluda('Nosaukumam vajag vismaz 2 zīmes.');
  let novads = null;
  if (nov) { const r = await atrastNovadu(env, nov); if (!r.novads) return { text: r.teksts }; novads = r.novads; }
  const q = norm(nos), where = `v.aktiva = 1 AND v.meklesana LIKE ? ESCAPE '\\'${novads ? ' AND v.novads_atvk = ?' : ''}`;
  const args = [`%${esc(q)}%`, ...(novads ? [novads.atvk] : [])];
  const [c, r] = await env.DB.batch([
    env.DB.prepare(`SELECT count(*) AS n FROM vietas v WHERE ${where}`).bind(...args),
    env.DB.prepare(`SELECT v.id, v.nosaukums, v.piebilde, n.nosaukums AS novads, v.reisi_darbdiena, v.limenis,
        (SELECT count(*) FROM zinojumi z WHERE z.vieta_id = v.id) AS zinojumi
      FROM vietas v LEFT JOIN novadi n ON n.atvk = v.novads_atvk WHERE ${where}
      ORDER BY v.meklesana = ? DESC, v.meklesana LIKE ? ESCAPE '\\' DESC, v.nosaukums LIMIT 15`).bind(...args, q, `${esc(q)}%`),
  ]);
  const kopa = c.results[0].n, vietas = r.results, kur = novads ? ` novadā ${novads.nosaukums}` : '';
  if (!kopa) return { text: `Neviena vieta ar nosaukumu „${nos}”${kur} nav atrasta. brauc.online ir tikai vietas, kur pietur autobuss vai vilciens; pamēģini īsāku nosaukuma daļu.`, data: { kopa, vietas } };
  return {
    text: `${kopa % 10 === 1 && kopa % 100 !== 11 ? 'Atrasta' : 'Atrastas'} ${sk(kopa, 'vieta', 'vietas')} „${nos}”${kur}${kopa > vietas.length ? `, rādītas ${vietas.length}` : ''}:\n` +
      vietas.map(v => `- ID ${v.id}: ${vNos(v)} — ${sk(v.reisi_darbdiena, 'atiešana', 'atiešanas')} darbdienā${v.zinojumi ? `, ${sk(v.zinojumi, 'ziņojums', 'ziņojumi')}` : ''}`).join('\n'),
    data: { kopa, vietas },
  };
}

const caTeksts = (k, c, o, h) => k == null ? 'nav vērtēts' : k === 'centrs' ? `vieta ir pašā centrā (${c})` :
  `${CA[k]} (${o ? `jāizbrauc līdz ${o}` : 'līdz 9:00 nevar ierasties'}; ${h ? `mājās ${h}` : 'pēc 16:00 atpakaļ nevar'})`;

async function apkalpojums(env, a) {
  const r = await atrastVietu(env, teksts(a, 'vieta', 60, true));
  if (!r.vieta) return { text: r.teksts };
  const v = r.vieta, [ned, zc] = await Promise.all([nedela(env),
    env.DB.prepare('SELECT count(*) AS n FROM zinojumi WHERE vieta_id = ?').bind(v.id).first()]);
  delete v.meklesana;
  const lines = [
    `${vNos(v)} — ID ${v.id}${v.aktiva ? '' : ' (pašreizējā sarakstā vairs nav)'}`,
    `Atiešanas no vietas tipiskā nedēļā${ned ? ` (no ${datums(ned)})` : ''}, jebkurā virzienā: darbdienā ${v.reisi_darbdiena}, sestdienā ${v.reisi_sestdiena}, svētdienā ${v.reisi_svetdiena}.`,
    v.pirmais ? `Pirmā–pēdējā atiešana darbdienā: ${v.pirmais}–${v.pedejais}.` : (v.limenis ? '' : 'Šī ir tikai galapunkts: transports te pienāk, bet neatiet.'),
    `Novada centrs${v.centrs && v.centrs_rezultats !== 'centrs' ? ` ${v.centrs}` : ''}, darbdienā līdz 9:00 un atpakaļ pēc 16:00: ${caTeksts(v.centrs_rezultats, v.centrs, v.centrs_izbraukt, v.centrs_majas)}.`,
    `Rīga, tāpat: ${caTeksts(v.riga_rezultats, 'Rīga', v.riga_izbraukt, v.riga_majas)}.`,
    `Ziņojumi par vietu: ${zc.n}${zc.n ? ' (sīkāk vietas_zinojumi)' : ''}.`,
    `Lapā: ${LAPA}/#vieta/${encodeURIComponent(v.id)}`,
  ].filter(Boolean);
  return { text: lines.join('\n'), data: { vieta: { ...v, apkalpojuma_limenis: v.limenis ? LIM[v.limenis] : null }, zinojumi: zc.n, tipiska_nedela: ned } };
}

async function statistika(env, a) {
  const nov = teksts(a, 'novads', 40, false);
  let novads = null;
  if (nov) { const r = await atrastNovadu(env, nov); if (!r.novads) return { text: r.teksts }; novads = r.novads; }
  const { results } = await env.DB.prepare(`
    SELECT n.atvk, n.nosaukums, n.centrs, count(v.id) AS vietas,
      coalesce(sum(v.centrs_rezultats IN ('ok','out','back','no')), 0) AS vertetas,
      coalesce(sum(v.centrs_rezultats IN ('out','back','no')), 0) AS nevar,
      coalesce(sum(v.centrs_rezultats = 'no'), 0) AS ne_turp_ne_atpakal
    FROM novadi n LEFT JOIN vietas v ON v.novads_atvk = n.atvk AND v.aktiva = 1
    ${novads ? 'WHERE n.atvk = ?' : ''} GROUP BY n.atvk ORDER BY n.nosaukums`).bind(...(novads ? [novads.atvk] : [])).all();
  const ned = await nedela(env), piez = `Vērtē darbdienu tipiskā nedēļā${ned ? ` (no ${datums(ned)})` : ''}; vietas pašā centrā neskaita. Lapā: ${LAPA}/#statistika`;
  if (novads) {
    const n = results[0];
    return {
      text: `${n.nosaukums} (centrs ${n.centrs}): ${sk(n.vietas, 'vieta', 'vietas')} ar sabiedrisko transportu. No ${n.vertetas} vērtētajām vietām ${n.nevar} (${pct(n.nevar, n.vertetas)}) darbdienā nevar nokļūt centrā līdz 9:00 un atgriezties pēc 16:00; ` +
        `no tām ${n.ne_turp_ne_atpakal} nevar ne turp, ne atpakaļ.\n${piez}`,
      data: { novads: n, tipiska_nedela: ned },
    };
  }
  const s = k => results.reduce((x, n) => x + n[k], 0), V = s('vertetas'), N = s('nevar');
  const lines = [...results].sort((x, y) => y.nevar / (y.vertetas || 1) - x.nevar / (x.vertetas || 1))
    .map(n => `- ${n.nosaukums}: ${n.nevar} no ${n.vertetas} (${pct(n.nevar, n.vertetas)})`);
  return {
    text: `Latvijā: no ${V} vērtētajām vietām ${N} (${pct(N, V)}) darbdienā nevar nokļūt sava novada centrā līdz 9:00 un atgriezties pēc 16:00. Kopā ${sk(s('vietas'), 'vieta', 'vietas')} ar sabiedrisko transportu.\n` +
      `Novadi un valstspilsētas, sākot ar lielāko šādu vietu daļu:\n${lines.join('\n')}\n${piez}`,
    data: { latvija: { vietas: s('vietas'), vertetas: V, nevar: N }, novadi: results, tipiska_nedela: ned },
  };
}

async function zinojumi(env, a) {
  const vs = teksts(a, 'vieta', 60, true);
  let skaits = a.skaits ?? 10;
  if (!Number.isInteger(skaits) || skaits < 1 || skaits > 20) throw new Kluda('Parametram "skaits" jābūt veselam skaitlim no 1 līdz 20.');
  const r = await atrastVietu(env, vs);
  if (!r.vieta) return { text: r.teksts };
  const v = r.vieta;
  const [c, z] = await env.DB.batch([
    env.DB.prepare('SELECT count(*) AS n FROM zinojumi WHERE vieta_id = ?').bind(v.id),
    env.DB.prepare('SELECT id, tips, teksts, izveidots FROM zinojumi WHERE vieta_id = ? ORDER BY izveidots DESC, id DESC LIMIT ?').bind(v.id, skaits),
  ]);
  const kopa = c.results[0].n, list = z.results;
  if (!kopa) return { text: `Par vietu ${vNos(v)} (ID ${v.id}) ziņojumu nav. Ziņojumu var atstāt lapā: ${LAPA}/#vieta/${encodeURIComponent(v.id)}`, data: { vieta_id: v.id, kopa, zinojumi: [] } };
  return {
    text: `Ziņojumi par vietu ${vNos(v)} (ID ${v.id}): ${kopa}${kopa > list.length ? `, rādīti jaunākie ${list.length}` : ''}.\n` +
      list.map(x => `- ${laiks(x.izveidots)} · ${TIPI[x.tips] || x.tips}: ${x.teksts}`).join('\n') +
      '\nZiņojumus raksta lapas apmeklētāji; tie nav pārbaudīti.',
    data: { vieta_id: v.id, kopa, zinojumi: list },
  };
}

const IZPILDE = { meklet_vietu: meklet, vietas_apkalpojums: apkalpojums, novada_statistika: statistika, vietas_zinojumi: zinojumi };

async function atbilde(env, msg) {
  const { id, method, params } = msg;
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (method === 'initialize') {
    const v = params?.protocolVersion;
    return ok({
      protocolVersion: VERSIJAS.includes(v) ? v : VERSIJAS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVERIS,
      instructions: 'Latvijas sabiedriskā transporta dati no brauc.online: vietas (pieturas un ciemi), atiešanu skaits tipiskā nedēļā, ' +
        'vai darbdienā var aizbraukt uz novada centru vai Rīgu līdz 9:00 un atpakaļ pēc 16:00, novadu statistika un apmeklētāju ziņojumi. ' +
        'Vietu meklē ar meklet_vietu, tad izmanto tās ID citos rīkos. Visi rīki tikai lasa datus.',
    });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: RIKI });
  if (method === 'tools/call') {
    const fn = IZPILDE[params?.name];
    if (!fn) return err(-32602, `Nezināms rīks: ${params?.name}. Pieejamie: ${Object.keys(IZPILDE).join(', ')}.`);
    const args = params.arguments ?? {};
    if (typeof args !== 'object' || Array.isArray(args)) return err(-32602, 'arguments jābūt objektam.');
    try {
      const r = await fn(env, args);
      return ok({ content: [{ type: 'text', text: r.text }], ...(r.data ? { structuredContent: r.data } : {}), isError: false });
    } catch (e) {
      if (e instanceof Kluda) return ok({ content: [{ type: 'text', text: e.message }], isError: true });
      throw e;
    }
  }
  return err(-32601, `Metode nav atbalstīta: ${method}`);
}

const rpcErr = (code, message, status = 400) => new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code, message } }), { status, headers: HEADERS });

export async function handleMcp(request, env) {
  if (request.method !== 'POST')
    return new Response(JSON.stringify({ kluda: 'MCP serveris pieņem tikai POST (JSON-RPC). Pievieno to Claude kā savienotāju: https://brauc.online/mcp', error: 'MCP endpoint accepts POST only.' }),
      { status: 405, headers: { ...HEADERS, Allow: 'POST' } });
  const raw = await request.text();
  if (raw.length > 20000) return rpcErr(-32600, 'Pieprasījums ir par lielu.', 413);
  let body;
  try { body = JSON.parse(raw); } catch { return rpcErr(-32700, 'Parse error: nederīgs JSON.'); }
  const list = Array.isArray(body) ? body : [body];
  if (!list.length || list.length > 20) return rpcErr(-32600, 'Invalid Request.');
  try {
    const out = [];
    for (const m of list) {
      if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0' || typeof m.method !== 'string') { out.push({ jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32600, message: 'Invalid Request.' } }); continue; }
      if (m.id === undefined) continue; // paziņojums (piem. notifications/initialized) — atbildi nesūta
      out.push(await atbilde(env, m));
    }
    if (!out.length) return new Response(null, { status: 202 });
    return new Response(JSON.stringify(Array.isArray(body) ? out : out[0]), { status: 200, headers: HEADERS });
  } catch (e) {
    console.error(e);
    return rpcErr(-32603, 'Servera kļūda. Mēģini vēlreiz pēc brīža.', 500);
  }
}
