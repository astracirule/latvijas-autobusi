// Kopīgs testiem: D1 aizstāj vietējā SQLite ar tām pašām migrācijām un datiem (db_data.js → data/db_seed.sql).
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const seedFile = path.join(R, 'data', 'db_seed.sql');
if (!existsSync(seedFile)) execFileSync(process.execPath, [path.join(R, 'db_data.js')], { stdio: 'inherit' });
export const seed = readFileSync(seedFile, 'utf8');

export function makeDb() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(path.join(R, 'migrations')).sort()) sql.exec(readFileSync(path.join(R, 'migrations', f), 'utf8'));
  sql.exec(seed);
  // tikpat, cik D1 API vajag api.js un mcp.js: prepare().bind().all()/first()/run(), batch()
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    all: async () => ({ results: sql.prepare(q).all(...args) }),
    first: async () => sql.prepare(q).get(...args) ?? null,
    run: async () => { const r = sql.prepare(q).run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { sql, DB: { prepare: q => stmt(q), batch: async list => Promise.all(list.map(s => s.all())) } };
}
