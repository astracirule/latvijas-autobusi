/* brauc.online Worker: lapas statiskos failus Cloudflare atdod pats (wrangler.toml [assets]);
   šeit nonāk tikai /api/* (run_worker_first) un pieprasījumi, kuriem faila nav.
   env.DB — D1 datubāze (migrations/), env.ASSETS — statiskie faili. */

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

// GET /api/meta — datu kopas apraksts un ierakstu skaits (pārbaudei, vai datubāze aizpildīta)
async function meta(env) {
  const [m, c] = await env.DB.batch([
    env.DB.prepare('SELECT atslega, vertiba FROM meta ORDER BY atslega'),
    env.DB.prepare(`SELECT (SELECT count(*) FROM novadi) AS novadi,
      (SELECT count(*) FROM vietas WHERE aktiva = 1) AS vietas,
      (SELECT count(*) FROM zinojumi) AS zinojumi`),
  ]);
  return json({ meta: Object.fromEntries(m.results.map(r => [r.atslega, r.vertiba])), skaits: c.results[0] });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        if (url.pathname === '/api/meta' && request.method === 'GET') return await meta(env);
        return json({ kluda: 'Šāda API adrese nav.' }, 404);
      } catch (e) {
        console.error(e);
        return json({ kluda: 'Servera kļūda. Mēģini vēlreiz pēc brīža.' }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
