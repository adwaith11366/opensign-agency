// The security core: two-step login (TOTP), encryption at rest (AES-256-GCM), account lockout, the audit log,
// the guest login's masked view, and the security headers. In-memory database, no network.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'on';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-securitycore';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';

import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';

const totp = await import('../src/security/totp.js');
const crypto = await import('../src/security/crypto.js');
const { createApp } = await import('../src/server/app.js');
const { db } = await import('../src/db/index.js');
const { upsertLead, addChatMessage, getChatHistory } = await import('../src/db/records.js');
const ws = await import('../src/workflow/workspaces.js');
const cl = await import('../src/workflow/clients.js');
const { encryptAtRest } = await import('../src/security/migrate.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

let ipn = 1;
const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.9.0.${ipn++}`, ...headers }, body: JSON.stringify(body || {}) });
const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];
const as = (cookie) => (method, path, body) => fetch(base + path, { method, headers: { cookie, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const boss = as(cookieOf(await post('/api/login', { username: 'boss', password: 'test-only-password' })));
const lead = upsertLead({ name: 'Kafejnīca Ābele', category: 'cafe', address: 'Brīvības iela 1, Rīga', source: 'test', source_ref: 'sc1', email: 'info@abele.lv', phone: '+371 2612 3456' }).lead;
const w = ws.ensureWorkspace(lead.id);

test('authenticator codes match RFC 6238, allow one step of clock drift, and work only once', () => {
  const secret = totp.base32Encode(Buffer.from('12345678901234567890'));
  // RFC 6238 appendix B (SHA-1): 94287082 at T=59 s, 07081804 at T=1111111109 s; the app shows the last 6 digits.
  assert.equal(totp.currentCode(secret, 59000), '287082');
  assert.equal(totp.currentCode(secret, 1111111109000), '081804');
  const t = 1111111109000;
  const n = totp.verifyCode(secret, '081804', -1, t);
  assert.ok(n !== null);
  assert.equal(totp.verifyCode(secret, '081804', n, t), null, 'the same code cannot be used twice');
  assert.ok(totp.verifyCode(secret, totp.currentCode(secret, t - 30000), -1, t) !== null, '30 s late is fine');
  assert.equal(totp.verifyCode(secret, totp.currentCode(secret, t - 90000), -1, t), null, '90 s late is not');
  assert.equal(totp.verifyCode(secret, 'abc123'), null);
});

test('AES-256-GCM: a fresh IV each time, bound to its place, tamper-proof, and rotatable', () => {
  const a = crypto.encrypt('Anna, +371 2000 0000', 'chat');
  const b = crypto.encrypt('Anna, +371 2000 0000', 'chat');
  assert.notEqual(a, b, 'a new random IV every time');
  assert.match(a, /^enc:v1:[0-9a-f]{8}:/);
  assert.equal(crypto.decrypt(a, 'chat'), 'Anna, +371 2000 0000');
  assert.throws(() => crypto.decrypt(a, 'client-profile'), 'copied to another column, it does not open');
  const tampered = a.slice(0, -4) + (a.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  assert.throws(() => crypto.decrypt(tampered, 'chat'), 'a changed value is detected');
  assert.equal(crypto.decrypt('plain text from before', 'chat'), 'plain text from before');
  // Rotation: the old key reads old data; the migration re-encrypts it with the new key.
  const oldKey = process.env.DATA_ENCRYPTION_KEY;
  addChatMessage('rotation-test', 'user', 'kept across a key change');
  process.env.DATA_ENCRYPTION_KEY_OLD = oldKey;
  process.env.DATA_ENCRYPTION_KEY = 'a'.repeat(64);
  assert.equal(getChatHistory('rotation-test')[0].content, 'kept across a key change');
  assert.ok(encryptAtRest() >= 1);
  const raw = db.prepare("SELECT content FROM chat_messages WHERE thread = 'rotation-test'").get().content;
  assert.equal(crypto.needsRotation(raw), false);
  delete process.env.DATA_ENCRYPTION_KEY_OLD;
  assert.equal(getChatHistory('rotation-test')[0].content, 'kept across a key change', 'readable with the new key alone');
  // And back again, so the other tests keep their key.
  process.env.DATA_ENCRYPTION_KEY_OLD = 'a'.repeat(64);
  process.env.DATA_ENCRYPTION_KEY = oldKey;
  encryptAtRest();
  delete process.env.DATA_ENCRYPTION_KEY_OLD;
  db.prepare("DELETE FROM chat_messages WHERE thread = 'rotation-test'").run();
});

test('chat history, workspace messages and client profiles are encrypted in the database', async () => {
  addChatMessage('mara', 'user', 'How many leads in Liepāja?');
  assert.match(db.prepare("SELECT content FROM chat_messages WHERE thread = 'mara'").get().content, /^enc:v1:/);
  assert.equal(getChatHistory('mara').at(-1).content, 'How many leads in Liepāja?');
  ws.say(w.id, 'Client', 'Our phone is +371 2999 1111');
  assert.ok(db.prepare('SELECT text FROM workspace_messages WHERE workspace_id = ?').all(w.id).every((m) => m.text.startsWith('enc:v1:')));
  assert.ok(ws.getWorkspace(w.id).messages.some((m) => m.text === 'Our phone is +371 2999 1111'));
  const { email, password } = cl.createClientLogin(w.id, 'owner@abele.lv');
  const c = as(cookieOf(await post('/api/client/login', { email, password })));
  await c('POST', '/api/client/profile', { fullName: 'Anna Bērziņa', contactEmail: 'anna@abele.lv', phone: '+371 2000 0000' });
  const raw = db.prepare('SELECT profile FROM client_accounts WHERE workspace_id = ?').get(w.id).profile;
  assert.match(raw, /^enc:v1:/);
  assert.doesNotMatch(raw, /Anna|anna@/);
  assert.equal((await (await c('GET', '/api/client/project')).json()).profile.fullName, 'Anna Bērziņa');
  // Plain rows written before encryption was on are encrypted at the next start.
  db.prepare("INSERT INTO chat_messages(thread, role, content, created_at) VALUES('old', 'user', 'old plain text', '2026-01-01')").run();
  encryptAtRest();
  assert.match(db.prepare("SELECT content FROM chat_messages WHERE thread = 'old'").get().content, /^enc:v1:/);
});

test('the owner turns on two-step login; then the password alone opens nothing', async () => {
  const setup = await (await boss('POST', '/api/mfa/setup')).json();
  assert.match(setup.otpauth, /^otpauth:\/\/totp\/OpenSign%20AI%3Aowner\?secret=[A-Z2-7]{32}&/);
  assert.equal((await boss('POST', '/api/mfa/confirm', { code: '000000' })).status, 400);
  assert.equal((await boss('POST', '/api/mfa/confirm', { code: totp.currentCode(setup.secret) })).status, 200);
  assert.match(db.prepare("SELECT value FROM settings WHERE key = 'mfa:owner'").get().value, /^enc:v1:/, 'the secret is stored encrypted');
  const first = await post('/api/login', { username: 'boss', password: 'test-only-password' });
  const step = await first.json();
  assert.equal(step.mfa, true);
  assert.equal(cookieOf(first), '', 'no session yet');
  const wrong = await post('/api/login/mfa', { ticket: step.ticket, code: '123456' });
  assert.equal(wrong.status, 401);
  assert.equal((await post('/api/login/mfa', { ticket: 'forged.ticket', code: totp.currentCode(setup.secret) })).status, 401);
  // The current code was used to confirm the setup, so wait for it to be the next one (replay protection).
  const t = Date.now();
  const next = totp.currentCode(setup.secret, t + 30000);
  const r = await post('/api/login/mfa', { ticket: step.ticket, code: next });
  assert.equal(r.status, 200);
  assert.match(cookieOf(r), /^os_session=/);
  // The same code again is refused.
  const again = await (await post('/api/login', { username: 'boss', password: 'test-only-password' })).json();
  assert.equal((await post('/api/login/mfa', { ticket: again.ticket, code: next })).status, 401);
  // Turning it off needs the password and a fresh code (a minute later, so the clock is moved on).
  mock.timers.enable({ apis: ['Date'], now: t + 60000 });
  try {
    assert.equal((await boss('POST', '/api/mfa/disable', { password: 'wrong', code: totp.currentCode(setup.secret, t + 60000) })).status, 401);
    assert.equal((await boss('POST', '/api/mfa/disable', { password: 'test-only-password', code: totp.currentCode(setup.secret, t + 60000) })).status, 200);
  } finally {
    mock.timers.reset();
  }
  assert.equal((await (await post('/api/login', { username: 'boss', password: 'test-only-password' })).json()).ok, true);
});

test('a client can turn on two-step login for their own account', async () => {
  const other = ws.ensureWorkspace(upsertLead({ name: 'Demo Kafejnīca', category: 'cafe', source: 'test', source_ref: 'sc2' }).lead.id);
  const { email, password } = cl.createClientLogin(other.id, 'demo-client@example.com');
  const c = as(cookieOf(await post('/api/client/login', { email, password })));
  const s = await (await c('POST', '/api/client/mfa/setup')).json();
  assert.equal((await c('POST', '/api/client/mfa/confirm', { code: totp.currentCode(s.secret) })).status, 200);
  const step = await (await post('/api/client/login', { email, password })).json();
  assert.equal(step.mfa, true);
  const r = await post('/api/client/login/mfa', { ticket: step.ticket, code: totp.currentCode(s.secret, Date.now() + 30000) });
  assert.equal(r.status, 200);
  assert.match(cookieOf(r), /^os_client=/);
  // A client ticket never opens the Boss's sign-in.
  assert.equal((await post('/api/login/mfa', { ticket: step.ticket, code: totp.currentCode(s.secret, Date.now() + 60000) })).status, 401);
});

test('the guest login sees email addresses and phone numbers masked, and no real client page', async () => {
  const g = await (await boss('POST', '/api/guest-login')).json();
  const step = await (await post('/api/login', { username: g.username, password: g.password })).json();
  const guest = as(cookieOf(await post('/api/login/mfa', { ticket: step.ticket, code: totp.currentCode(g.mfa.secret) })));
  const mine = (await (await guest('GET', '/api/leads')).json()).find((l) => l.id === lead.id);
  assert.equal(mine.email, 'i•••@•••.lv');
  assert.equal(mine.phone, '+••• •••• ••56');
  assert.equal(mine.name, 'Kafejnīca Ābele', 'names and the rest stay readable');
  const full = (await (await boss('GET', '/api/leads')).json()).find((l) => l.id === lead.id);
  assert.equal(full.email, 'info@abele.lv', 'the owner sees everything');
  const text = JSON.stringify(await (await guest('GET', `/api/workspaces/${w.id}`)).json());
  assert.doesNotMatch(text, /info@abele\.lv|anna@abele\.lv|2999 1111/);
  assert.equal((await guest('POST', `/api/workspaces/${w.id}/view-as-client`)).status, 403);
  assert.equal((await guest('POST', '/api/mfa/setup')).status, 403);
});

test('the audit log records sign-ins, failures, lockouts and changes, never passwords', async () => {
  for (let i = 0; i < 5; i++) await post('/api/login', { username: 'boss', password: `wrong-password-${i}` });
  const locked = await post('/api/login', { username: 'boss', password: 'test-only-password' });
  assert.equal(locked.status, 429);
  await boss('PUT', '/api/settings', { boss_name: 'Audit test' });
  const log = await (await boss('GET', '/api/audit?limit=500')).json();
  const actions = log.map((l) => l.action);
  assert.ok(actions.includes('signed in'));
  assert.ok(actions.includes('sign-in failed: wrong username or password'));
  assert.ok(actions.includes('sign-in failed: wrong two-step code'));
  assert.ok(actions.includes('sign-in refused: account locked'));
  assert.ok(actions.includes('PUT /api/settings'));
  assert.ok(log.some((l) => l.actor === 'guest' && l.action === 'signed in'));
  assert.ok(log.some((l) => /^client #\d+$/.test(l.actor) && l.action === 'two-step login turned on'));
  assert.doesNotMatch(JSON.stringify(log), /wrong-password-|test-only-password/, 'no password is ever recorded');
});

test('security headers on the agency pages', async () => {
  const r = await fetch(base + '/login', { headers: { 'X-Forwarded-Proto': 'https' } });
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self';/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(r.headers.get('strict-transport-security'), /max-age=31536000/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('permissions-policy'), /camera=\(\)/);
  assert.equal((await fetch(base + '/login')).headers.get('strict-transport-security'), null, 'HSTS only over HTTPS');
  const html = await r.text();
  assert.doesNotMatch(html, /<script>(?!<\/script>)/, 'no inline script on the sign-in page');
});

test('data encrypted with the key from SESSION_SECRET still opens after a DATA_ENCRYPTION_KEY is set', () => {
  const set = process.env.DATA_ENCRYPTION_KEY;
  delete process.env.DATA_ENCRYPTION_KEY;
  assert.equal(crypto.keyInfo().derivedFromSessionSecret, true);
  const v = crypto.encrypt('written before the key was set', 'chat');
  process.env.DATA_ENCRYPTION_KEY = 'b'.repeat(64);
  assert.equal(crypto.decrypt(v, 'chat'), 'written before the key was set');
  assert.equal(crypto.needsRotation(v), true, 'the start-up migration moves it to the new key');
  process.env.DATA_ENCRYPTION_KEY = set;
});
