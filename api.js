/* brauc.online API loģika (to importē worker.js; testi — tests/api.test.mjs).
   handle() saņem visus /api/* pieprasījumus; pārējo atdod env.ASSETS (statiskie faili).
   env.DB — D1 datubāze (migrations/), env.ASSETS — statiskie faili.

   API (visas atbildes JSON; kļūdām { kluda, error } vai { kludas: [{ lauks, kods, kluda, error }] }):
     GET  /api/meta                datu kopas apraksts un ierakstu skaits
     GET  /api/novadi              novadi ar vietu skaitu un cik vietu nevar aizbraukt uz novada centru
     GET  /api/vietas?q=&novads=&limenis=&centrs=&kartot=&lapa=   vietu saraksts (50 lapā)
     GET  /api/vietas/:id          viena vieta ar novadu un ziņojumiem
     POST /api/zinojumi            jauns ziņojums { vieta_id, tips, teksts } — dati pārbaudīti šeit, ne tikai pārlūkā
     POST /mcp                     MCP serveris Claude (mcp.js), tikai lasa
*/

import { handleMcp } from './mcp.js';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const fail = (status, kluda, error) => json({ kluda, error }, status);

export const LIMENI = ['h', 'm', 'l', 'v', 'n'];
export const REZULTATI = ['ok', 'out', 'back', 'no', 'centrs'];
export const TIPI = ['saraksts', 'pietura', 'pieejamiba', 'drosiba', 'cits'];
export const TEKSTS_MIN = 10, TEKSTS_MAX = 500;
const LAPA = 50;
// pret pārpludināšanu (bez personas datiem): ne vairāk kā 3 ziņojumi par vienu vietu 10 minūtēs un 60 kopā stundā
const LIM_VIETA = 3, LIM_KOPA = 60;

// tā pati normalizācija kā app.js norm() un db_data.js (kolonna vietas.meklesana)
export const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

async function meta(env) {
  const [m, c] = await env.DB.batch([
    env.DB.prepare('SELECT atslega, vertiba FROM meta ORDER BY atslega'),
    env.DB.prepare(`SELECT (SELECT count(*) FROM novadi) AS novadi,
      (SELECT count(*) FROM vietas WHERE aktiva = 1) AS vietas,
      (SELECT count(*) FROM zinojumi) AS zinojumi`),
  ]);
  return json({ meta: Object.fromEntries(m.results.map(r => [r.atslega, r.vertiba])), skaits: c.results[0] });
}

// "nevar" — vietas, no kurām darbdienā nevar būt centrā līdz 9:00 un mājās pēc 16:00 (vietas pašā centrā neskaita)
async function novadi(env) {
  const { results } = await env.DB.prepare(`
    SELECT n.atvk, n.nosaukums, n.centrs, n.valstspilseta,
      count(v.id) AS vietas,
      sum(v.centrs_rezultats IN ('ok', 'out', 'back', 'no')) AS vertetas,
      sum(v.centrs_rezultats IN ('out', 'back', 'no')) AS nevar
    FROM novadi n LEFT JOIN vietas v ON v.novads_atvk = n.atvk AND v.aktiva = 1
    GROUP BY n.atvk ORDER BY n.nosaukums`).all();
  return json({ novadi: results });
}

async function vietas(env, url) {
  const p = url.searchParams, where = ['v.aktiva = 1'], args = [];
  const q = (p.get('q') || '').trim(), novads = p.get('novads') || '', limenis = p.get('limenis') || '';
  const centrs = p.get('centrs') || '', kartot = p.get('kartot') || 'nosaukums', lapa = Number(p.get('lapa') || 1);
  if (q.length > 60) return fail(400, 'Meklējamais teksts ir par garu (līdz 60 zīmēm).', 'Search text is too long (max 60 characters).');
  if (novads && !/^\d{7}$/.test(novads)) return fail(400, 'Novada kods nav derīgs.', 'Invalid municipality code.');
  if (limenis && !LIMENI.includes(limenis)) return fail(400, `Apkalpojuma līmenis var būt: ${LIMENI.join(', ')}.`, `Service level must be one of: ${LIMENI.join(', ')}.`);
  if (centrs && !REZULTATI.includes(centrs)) return fail(400, `Rezultāts var būt: ${REZULTATI.join(', ')}.`, `Result must be one of: ${REZULTATI.join(', ')}.`);
  if (!['nosaukums', 'reisi_daudz', 'reisi_maz'].includes(kartot)) return fail(400, 'Kārtot var pēc: nosaukums, reisi_daudz, reisi_maz.', 'Sort must be: nosaukums, reisi_daudz, reisi_maz.');
  if (!Number.isInteger(lapa) || lapa < 1 || lapa > 500) return fail(400, 'Lapas numurs nav derīgs.', 'Invalid page number.');
  if (q) { where.push("v.meklesana LIKE ? ESCAPE '\\'"); args.push(`%${norm(q).replace(/[\\%_]/g, c => '\\' + c)}%`); }
  if (novads) { where.push('v.novads_atvk = ?'); args.push(novads); }
  if (limenis) { where.push('v.limenis = ?'); args.push(limenis); }
  if (centrs) { where.push('v.centrs_rezultats = ?'); args.push(centrs); }
  const order = { nosaukums: 'v.nosaukums, v.piebilde', reisi_daudz: 'v.reisi_darbdiena DESC, v.nosaukums', reisi_maz: 'v.reisi_darbdiena, v.nosaukums' }[kartot];
  const w = where.join(' AND ');
  const [cnt, rows] = await env.DB.batch([
    env.DB.prepare(`SELECT count(*) AS n FROM vietas v WHERE ${w}`).bind(...args),
    env.DB.prepare(`SELECT v.id, v.nosaukums, v.piebilde, v.novads_atvk, n.nosaukums AS novads, v.reisi_darbdiena, v.limenis,
        v.centrs, v.centrs_rezultats, (SELECT count(*) FROM zinojumi z WHERE z.vieta_id = v.id) AS zinojumi
      FROM vietas v LEFT JOIN novadi n ON n.atvk = v.novads_atvk WHERE ${w} ORDER BY ${order} LIMIT ${LAPA} OFFSET ${(lapa - 1) * LAPA}`).bind(...args),
  ]);
  return json({ kopa: cnt.results[0].n, lapa, lapas_izmers: LAPA, vietas: rows.results });
}

async function vieta(env, id) {
  if (!/^[\w:.-]{1,40}$/.test(id)) return fail(400, 'Vietas ID nav derīgs.', 'Invalid place ID.');
  const [v, z] = await env.DB.batch([
    env.DB.prepare(`SELECT v.*, n.nosaukums AS novads FROM vietas v LEFT JOIN novadi n ON n.atvk = v.novads_atvk WHERE v.id = ?`).bind(id),
    env.DB.prepare('SELECT id, tips, teksts, izveidots FROM zinojumi WHERE vieta_id = ? ORDER BY izveidots DESC, id DESC LIMIT 50').bind(id),
  ]);
  const row = v.results[0];
  if (!row) return fail(404, 'Vieta nav atrasta.', 'Place not found.');
  delete row.meklesana;
  return json({ vieta: row, zinojumi: z.results });
}

// Ziņojuma pārbaude: atgriež kļūdu sarakstu (tukšs — dati derīgi). Teksts jau apgriezts.
export function parbaudit(b) {
  const e = [], add = (lauks, kods, kluda, error) => e.push({ lauks, kods, kluda, error });
  if (typeof b.vieta_id !== 'string' || !b.vieta_id) add('vieta_id', 'vieta_nav', 'Izvēlies vietu.', 'Choose a place.');
  else if (!/^[\w:.-]{1,40}$/.test(b.vieta_id)) add('vieta_id', 'vieta_nederiga', 'Vietas ID nav derīgs.', 'Invalid place ID.');
  if (!TIPI.includes(b.tips)) add('tips', 'tips_nederigs', 'Izvēlies ziņojuma veidu no saraksta.', 'Choose a report type from the list.');
  if (typeof b.teksts !== 'string' || !b.teksts) add('teksts', 'teksts_tukss', 'Apraksti, kas noticis.', 'Describe the problem.');
  else if (b.teksts.length < TEKSTS_MIN) add('teksts', 'teksts_iss', `Teksts ir par īsu: vajag vismaz ${TEKSTS_MIN} zīmes (tagad ${b.teksts.length}).`, `Text is too short: at least ${TEKSTS_MIN} characters (now ${b.teksts.length}).`);
  else if (b.teksts.length > TEKSTS_MAX) add('teksts', 'teksts_gars', `Teksts ir par garu: līdz ${TEKSTS_MAX} zīmēm (tagad ${b.teksts.length}).`, `Text is too long: at most ${TEKSTS_MAX} characters (now ${b.teksts.length}).`);
  else if (/https?:\/\/|www\.|<[a-z/]/i.test(b.teksts)) add('teksts', 'teksts_saite', 'Tekstā nedrīkst būt saites vai HTML.', 'Links and HTML are not allowed.');
  return e;
}

async function jaunsZinojums(env, request) {
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json'))
    return fail(415, 'Dati jāsūta JSON formātā.', 'Send data as JSON.');
  const raw = await request.text();
  if (raw.length > 4000) return fail(413, 'Pieprasījums ir par lielu.', 'Request is too large.');
  let b;
  try { b = JSON.parse(raw); } catch { return fail(400, 'Dati nav derīgs JSON.', 'Invalid JSON.'); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return fail(400, 'Dati nav derīgs JSON objekts.', 'Body must be a JSON object.');
  if (b.botcheck) return fail(400, 'Ziņojums noraidīts.', 'Report rejected.'); // slēpts lauks, ko aizpilda tikai roboti
  const z = { vieta_id: b.vieta_id, tips: b.tips, teksts: typeof b.teksts === 'string' ? b.teksts.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim() : b.teksts };
  const kludas = parbaudit(z);
  if (kludas.length) return json({ kludas }, 400);
  const [v, lim] = await env.DB.batch([
    env.DB.prepare('SELECT id, aktiva FROM vietas WHERE id = ?').bind(z.vieta_id),
    env.DB.prepare(`SELECT sum(vieta_id = ? AND izveidots >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-10 minutes')) AS vieta,
      count(*) AS kopa FROM zinojumi WHERE izveidots >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour')`).bind(z.vieta_id),
  ]);
  const vt = v.results[0];
  if (!vt) return json({ kludas: [{ lauks: 'vieta_id', kods: 'vieta_nav_atrasta', kluda: 'Šādas vietas nav datubāzē.', error: 'This place is not in the database.' }] }, 400);
  if (!vt.aktiva) return json({ kludas: [{ lauks: 'vieta_id', kods: 'vieta_neaktiva', kluda: 'Šajā vietā autobusi vairs nekursē, tāpēc ziņojumus nepieņem.', error: 'This place is no longer served, so reports are closed.' }] }, 400);
  const l = lim.results[0];
  if ((l.vieta || 0) >= LIM_VIETA || l.kopa >= LIM_KOPA)
    return fail(429, 'Par daudz ziņojumu īsā laikā. Mēģini vēlreiz pēc 10 minūtēm.', 'Too many reports in a short time. Try again in 10 minutes.');
  const row = await env.DB.prepare('INSERT INTO zinojumi (vieta_id, tips, teksts) VALUES (?, ?, ?) RETURNING id, vieta_id, tips, teksts, izveidots')
    .bind(z.vieta_id, z.tips, z.teksts).first();
  return json({ zinojums: row }, 201);
}

export async function handle(request, env) {
  const url = new URL(request.url), path = url.pathname, m = request.method;
  if (path === '/mcp' || path === '/mcp/') return handleMcp(request, env);
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
  try {
    if (path === '/api/meta' && m === 'GET') return await meta(env);
    if (path === '/api/novadi' && m === 'GET') return await novadi(env);
    if (path === '/api/vietas' && m === 'GET') return await vietas(env, url);
    if (path.startsWith('/api/vietas/') && m === 'GET') return await vieta(env, decodeURIComponent(path.slice(12)));
    if (path === '/api/zinojumi' && m === 'POST') return await jaunsZinojums(env, request);
    if (['/api/meta', '/api/novadi', '/api/vietas', '/api/zinojumi'].includes(path) || path.startsWith('/api/vietas/'))
      return fail(405, 'Šī metode šai adresei nav atļauta.', 'Method not allowed.');
    return fail(404, 'Šāda API adrese nav.', 'No such API endpoint.');
  } catch (e) {
    console.error(e);
    return fail(500, 'Servera kļūda. Mēģini vēlreiz pēc brīža.', 'Server error. Please try again shortly.');
  }
}
