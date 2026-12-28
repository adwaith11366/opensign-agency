// What a stranger on the public URL can and can't do. In-memory database, no network.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-security';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

mkdirSync('./out/test-security/sites/draft-cafe', { recursive: true });
writeFileSync('./out/test-security/sites/draft-cafe/index.html', '<h1>demo</h1>');
writeFileSync('./out/test-security/sites/draft-cafe/chatbot.json', '{}');

const { createApp } = await import('../src/server/app.js');
const { addOutput, setOutputStatus } = await import('../src/db/records.js');
const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
const send = (path, body, headers = {}) =>
  fetch(base + path, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('private pages and data need the Boss login', async () => {
  for (const p of ['/api/tasks', '/api/leads', '/api/bookings', '/api/settings', '/api/reports/export.csv', '/api/chat/mara']) assert.equal((await fetch(base + p)).status, 401, p);
  for (const p of ['/app', '/files/audits/x.html']) assert.equal((await fetch(base + p, { redirect: 'manual' })).status, 302, p);
  for (const p of ['/.env', '/service-account.json', '/data/agency.db', '/assets/../.env', '/sites/..%2f..%2f.env']) assert.notEqual((await fetch(base + p, { redirect: 'manual' })).status, 200, p);
  assert.equal((await fetch(base + '/api/tasks', { headers: { cookie: 'os_session=forged.forged' } })).status, 401);
});

test('draft sites are private, approved ones are public and sandboxed', async () => {
  const o = addOutput({ agent: 'Arturs', kind: 'site', title: 'x', client_slug: 'draft-cafe', path: '/sites/draft-cafe/' });
  assert.equal((await fetch(base + '/sites/draft-cafe/')).status, 404);
  setOutputStatus(o.id, 'approved');
  const r = await fetch(base + '/sites/draft-cafe/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /^sandbox (?!.*allow-same-origin)/);
  assert.equal((await fetch(base + '/sites/draft-cafe/chatbot.json')).status, 404);
});

test('sandboxed pages can still book, and bookings are limited', async () => {
  const pre = await fetch(base + '/api/public/booking/draft-cafe', { method: 'OPTIONS', headers: { Origin: 'null' } });
  assert.equal(pre.status, 204);
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await send('/api/public/booking/draft-cafe', { name: 'a', contact: 'b' })).status);
  // The first ten are answered (here refused: that site takes no bookings, and the details are wrong); the eleventh is held back.
  assert.ok(codes.slice(0, 10).every((c) => c !== 429 && c < 500), String(codes));
  assert.equal(codes[10], 429);
});

test('login: per-visitor limit, and Secure cookie behind https', async () => {
  const bad = { username: 'boss', password: 'nope' };
  const a = { 'X-Forwarded-For': '203.0.113.1', 'X-Forwarded-Proto': 'https' };
  const ok = await send('/api/login', { username: 'boss', password: 'test-only-password' }, { 'X-Forwarded-For': '203.0.113.2', 'X-Forwarded-Proto': 'https' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly.*Secure/);
  // One account: locked after 5 failures, from any address.
  for (let i = 0; i < 5; i++) assert.equal((await send('/api/login', bad, { ...a, 'X-Forwarded-For': `203.0.113.${50 + i}` })).status, 401);
  const locked = await send('/api/login', bad, { ...a, 'X-Forwarded-For': '203.0.113.99' });
  assert.equal(locked.status, 429);
  assert.match((await locked.json()).error, /locked/);
  // One address: blocked after 8 failures, whatever the usernames.
  for (let i = 0; i < 8; i++) assert.equal((await send('/api/login', { username: `nobody${i}`, password: 'x' }, a)).status, 401);
  assert.equal((await send('/api/login', { username: 'someone-else', password: 'x' }, a)).status, 429);
  // Even the right password is refused while the account is locked.
  assert.equal((await send('/api/login', { username: 'boss', password: 'test-only-password' }, { 'X-Forwarded-For': '203.0.113.200' })).status, 429);
});
