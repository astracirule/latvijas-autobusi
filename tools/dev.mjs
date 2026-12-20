// Lokāls izstrādes serveris bez wrangler: statiskie faili no repozitorija saknes + /api caur to pašu api.js,
// D1 vietā SQLite fails data/dev.sqlite (migrācijas + data/db_seed.sql; ziņojumi saglabājas starp palaišanām).
//   node db_data.js        (vienreiz, sagatavo data/db_seed.sql)
//   node tools/dev.mjs     → http://127.0.0.1:8787
// Node 22.5+ (node:sqlite). Īstajā lapā tas pats kods darbojas Cloudflare Workers ar D1 (wrangler.toml).
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { handle } from '../api.js';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8787);
const seedFile = path.join(R, 'data', 'db_seed.sql');
if (!existsSync(seedFile)) { console.error('Nav data/db_seed.sql — vispirms palaid: node db_data.js'); process.exit(1); }

const sql = new DatabaseSync(path.join(R, 'data', 'dev.sqlite'));
sql.exec('PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS d1_migrations (name TEXT PRIMARY KEY)');
for (const f of readdirSync(path.join(R, 'migrations')).filter(f => f.endsWith('.sql')).sort()) {
  if (sql.prepare('SELECT 1 FROM d1_migrations WHERE name = ?').get(f)) continue;
  sql.exec(readFileSync(path.join(R, 'migrations', f), 'utf8'));
  sql.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(f);
  console.log('migrācija', f);
}
sql.exec(readFileSync(seedFile, 'utf8'));

// tikpat, cik D1 API vajag api.js
const stmt = (q, args = []) => ({
  bind: (...a) => stmt(q, a),
  all: async () => ({ results: sql.prepare(q).all(...args) }),
  first: async () => sql.prepare(q).get(...args) ?? null,
  run: async () => { const r = sql.prepare(q).run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
});
const DB = { prepare: q => stmt(q), batch: async list => Promise.all(list.map(s => s.all())) };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.normalize(path.join(R, p));
    if (!f.startsWith(R) || /[\\/]\.|[\\/](migrations|tests|tools|gtfs)[\\/]|\.sqlite$/.test(f.slice(R.length)) || !existsSync(f) || !statSync(f).isFile())
      return new Response('Nav atrasts', { status: 404 });
    return new Response(readFileSync(f), { headers: { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' } });
  },
};

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await handle(new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), { DB, ASSETS });
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`brauc.online lokāli: http://127.0.0.1:${PORT}/`));
