// Copies the local database and files into an EMPTY Turso database, once, before the first deployment.
// Usage: node scripts/copy-to-turso.js
import '../src/lib/env.js';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import Database from 'libsql';

const source = new Database(process.env.DATABASE_PATH || './data/agency.db');
process.env.USE_TURSO = '1';
process.env.DATABASE_PATH = './out/turso-copy.db';
for (const end of ['', '-wal', '-shm', '-info', '-client_wal_index']) rmSync(process.env.DATABASE_PATH + end, { force: true });
const { db, tx } = await import('../src/db/index.js');

const TABLES = ['tasks', 'task_events', 'leads', 'outputs', 'bookings', 'chat_messages', 'settings'];
const count = (d, t) => d.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
if (count(db, 'tasks') > 0) {
  console.error('Turso already has tasks. Nothing was copied.');
  process.exit(1);
}
tx(() => {
  for (const t of TABLES) {
    for (const row of source.prepare(`SELECT * FROM ${t}`).all([])) {
      const cols = Object.keys(row);
      db.prepare(`INSERT INTO ${t}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map((c) => row[c]));
    }
  }
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else db.prepare('INSERT INTO files(path, content, updated_at) VALUES(?,?,?)').run(relative('./data', full).replace(/\\/g, '/'), readFileSync(full, 'utf8'), new Date().toISOString());
    }
  };
  for (const d of ['./data/files', './data/sites']) walk(d);
});
let ok = true;
for (const t of TABLES) {
  const [a, b] = [count(source, t), count(db, t)];
  if (a !== b) ok = false;
  console.log(`${t}: ${a} local, ${b} in Turso`);
}
console.log(`files: ${count(db, 'files')} in Turso`);
process.exit(ok ? 0 : 1);
