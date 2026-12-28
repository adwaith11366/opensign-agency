// Demo mode (nothing leaves the agency), the guest login (sees and tries everything, can't go live or delete),
// the owner's email login (the only one who can go live), and "Open as the client".
process.env.DATABASE_PATH = ':memory:';
delete process.env.DEMO_MODE; // as on the server: the Boss's switch, on by default
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-demo';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';
process.env.PUBLIC_URL = 'https://agency.example';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const { createApp } = await import('../src/server/app.js');
const { upsertLead, addOutput, getOutput } = await import('../src/db/records.js');
const { db } = await import('../src/db/index.js');
const ws = await import('../src/workflow/workspaces.js');
const demo = await import('../src/workflow/demo.js');
const { sendEmail } = await import('../src/bridges/mailer.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
// The email service: in demo mode it must never be called.
const reached = [];
const script = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { const m = JSON.parse(b); if (m.action === 'send') reached.push(m); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, to: m.to, test: false, live: true, limit: 5, sentToday: 0, threadId: 't', messageId: 'm' })); }); }).listen(0, '127.0.0.1');
await new Promise((r) => script.once('listening', r));
process.env.MAIL_WEBHOOK_URL = `http://127.0.0.1:${script.address().port}/`;
process.env.MAIL_WEBHOOK_SECRET = 'test-only-mail-secret-0123456789';
after(() => { server.close(); script.close(); });

let ipn = 1;
// With mfaSecret, the second step too (the code from the authenticator app).
const { currentCode } = await import('../src/security/totp.js');
const signIn = async (username, password, mfaSecret = null) => {
  const ip = `10.1.0.${ipn++}`;
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(body) });
  let r = await post('/api/login', { username, password });
  let body = await r.json();
  if (body.mfa && mfaSecret) { r = await post('/api/login/mfa', { ticket: body.ticket, code: currentCode(mfaSecret) }); body = await r.json(); }
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], body };
};
const as = (cookie) => (method, path, body) => fetch(base + path, { method, headers: { cookie, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const boss = as((await signIn('boss', 'test-only-password')).cookie);

const lead = upsertLead({ name: 'Laristita', category: 'cafe', address: 'Riga', source: 'test', source_ref: 'd1', email: 'info@laristita.lv' }).lead;
const w = ws.ensureWorkspace(lead.id);

test('demo mode is on by default and nothing leaves: approved emails, client logins, booking emails', async () => {
  assert.equal(demo.isDemoMode(), true);
  assert.equal((await (await boss('GET', '/api/system')).json()).demoMode, true);
  // An approved first email: "sent" is held; it stays approved, ready for later.
  const o = addOutput({ task_id: null, agent: 'elina', kind: 'outreach', title: 'First email', body: 'Subject: Hello\n\nHi', lead_id: lead.id, status: 'approved' });
  const r = await (await boss('POST', `/api/outputs/${o.id}/send`)).json();
  assert.equal(r.held, true);
  assert.equal(getOutput(o.id).status, 'approved');
  // A client login email.
  const login = await (await boss('POST', `/api/workspaces/${w.id}/client-login`, { email: 'owner@laristita.lv' })).json();
  assert.equal(login.emailed.held, true);
  // A booking email (through the email service).
  assert.deepEqual(await sendEmail({ to: 'guest@example.com', subject: 'Your booking', text: 'x', kind: 'booking-received' }), { provider: 'demo', held: true });
  assert.deepEqual(reached, [], 'the email service was never called');
  const held = await (await boss('GET', '/api/held-emails')).json();
  assert.deepEqual(held.map((h) => h.to_addr).sort(), ['guest@example.com', 'info@laristita.lv', 'owner@laristita.lv']);
});

test('the guest login sees and tries everything, but cannot go live, change logins, reset or delete', async () => {
  const g = await (await boss('POST', '/api/guest-login')).json();
  assert.match(g.username, /^guest-[a-z]{4}$/);
  assert.equal(g.password.length, 12);
  // The guest login always asks for a code: the password alone opens nothing.
  const half = await signIn(g.username, g.password);
  assert.equal(half.body.mfa, true);
  assert.equal(half.cookie, '');
  assert.match(g.mfa.qr, /^data:image\/png;base64,/);
  const signed = await signIn(g.username, g.password, g.mfa.secret);
  assert.equal(signed.body.role, 'guest');
  const guest = as(signed.cookie);
  for (const path of ['/api/leads', '/api/tasks', '/api/workspaces', '/api/system', '/api/bookings']) assert.equal((await guest('GET', path)).status, 200, path);
  assert.equal((await guest('POST', '/api/tasks', { title: 'Find cafes in Riga', agent: 'andris', priority: 'Medium' })).status < 300, true, 'they can try the agency');
  for (const [m, path, body] of [['POST', '/api/demo-mode', { on: false, password: 'test-only-password' }], ['PUT', '/api/settings', { boss_name: 'X' }], ['POST', '/api/guest-login'], ['POST', '/api/fresh', { confirm: 'DELETE', keep: [] }], ['POST', `/api/workspaces/${w.id}/reset`, { confirm: 'RESET' }], ['POST', `/api/workspaces/${w.id}/client-login`, {}], ['DELETE', '/api/photos/1']]) {
    assert.equal((await guest(m, path, body)).status, 403, `${m} ${path}`);
  }
  assert.equal(demo.isDemoMode(), true);
  assert.equal((await (await guest('GET', '/api/system')).json()).role, 'guest');
});

test('"Open as the client": the agency sees the client page as the client does, without a password', async () => {
  const other = ws.ensureWorkspace(upsertLead({ name: 'No Login Yet', category: 'cafe', address: 'Riga', source: 'test', source_ref: 'd2' }).lead.id);
  const r = await boss('POST', `/api/workspaces/${other.id}/view-as-client`);
  const client = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(client, /^os_client=/);
  const p = await (await fetch(base + '/api/client/project', { headers: { cookie: client } })).json();
  assert.equal(p.business, 'No Login Yet');
  assert.equal(p.agencyView, true);
  assert.equal(p.demoMode, true);
  assert.deepEqual(reached, [], 'no login email went anywhere');
});

test('only the owner, with their email and password again, can start the agency live; then the guest is out', async () => {
  process.env.BOSS_EMAIL = 'Me@Example.com';
  try {
    assert.equal((await signIn('boss', 'test-only-password')).status, 401, 'once an email is set, the username no longer signs in');
    const me = await signIn('me@example.COM', 'test-only-password');
    assert.equal(me.body.role, 'boss');
    const owner = as(me.cookie);
    assert.equal((await owner('POST', '/api/demo-mode', { on: false, password: 'wrong' })).status, 401);
    assert.equal(demo.isDemoMode(), true);
    const g = await (await owner('POST', '/api/guest-login')).json();
    const guest = as((await signIn(g.username, g.password)).cookie);
    assert.equal((await owner('POST', '/api/demo-mode', { on: false, password: 'test-only-password' })).status, 200);
    assert.equal(demo.isDemoMode(), false);
    assert.equal((await guest('GET', '/api/leads')).status, 401, 'the guest session ends when the agency goes live');
    assert.equal((await signIn(g.username, g.password)).status, 401, 'and the guest cannot sign in while live');
    await owner('POST', '/api/demo-mode', { on: true });
    assert.equal(demo.isDemoMode(), true);
  } finally { delete process.env.BOSS_EMAIL; }
});
