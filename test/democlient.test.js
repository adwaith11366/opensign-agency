// The demo client: a made-up café a lecturer can sign in to (with two-step login), that never reaches a real
// person and stays out of the agency's real work.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'on';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-democlient';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const { createApp } = await import('../src/server/app.js');
const { currentCode } = await import('../src/security/totp.js');
const { reservedAddress } = await import('../src/workflow/demo.js');
const { readiness } = await import('../src/workflow/launch.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
let ipn = 1;
const post = (path, body, cookie = '') => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.7.0.${ipn++}`, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body || {}) });
const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];
const boss = cookieOf(await post('/api/login', { username: 'boss', password: 'test-only-password' }));
const get = (path, cookie) => fetch(base + path, { headers: { cookie } }).then((r) => r.json());

let demo;
test('the owner makes the demo client; it signs in with password and code and sees its made-up café', async () => {
  demo = await (await post('/api/demo-client', {}, boss)).json();
  assert.equal(demo.email, 'demo-client@opensign.example');
  assert.equal(demo.password.length >= 10, true);
  const step = await (await post('/api/client/login', { email: demo.email, password: demo.password })).json();
  assert.equal(step.mfa, true, 'two-step login is always on for the demo client');
  const r = await post('/api/client/login/mfa', { ticket: step.ticket, code: currentCode(demo.mfa.secret) });
  assert.equal(r.status, 200);
  const c = cookieOf(r);
  const p = await get('/api/client/project', c);
  assert.equal(p.business, 'Demo Kafejnīca');
  assert.equal(p.profile.fullName, 'Anna Paraudziņa');
  const bookings = await get('/api/client/bookings', c);
  assert.equal(bookings.upcoming.length, 3, 'three upcoming bookings to try (and one past)');
  const plans = await get('/api/client/plans', c);
  assert.equal(plans.current?.id, 'pro');
  assert.equal((await fetch(base + '/sites/demo-kafejnica/')).status, 200, 'its website is public');
});

test('making it again gives a new password and key, without a second café', async () => {
  const again = await (await post('/api/demo-client', {}, boss)).json();
  assert.notEqual(again.password, demo.password);
  assert.notEqual(again.mfa.secret, demo.mfa.secret);
  assert.equal(again.workspaceId, demo.workspaceId);
  assert.equal((await post('/api/client/login', { email: demo.email, password: demo.password })).status, 401, 'the old password stops working');
  demo = again;
});

test('nothing about it is real or reachable: reserved addresses, no launch, no emails', async () => {
  const all = JSON.stringify(await get(`/api/workspaces/${demo.workspaceId}`, boss));
  for (const m of all.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []) assert.ok(reservedAddress(m), `${m} is a reserved address`);
  assert.ok(reservedAddress('demo-client@opensign.example'));
  assert.equal(reservedAddress('info@abele.lv'), false);
  assert.equal(readiness().rows.some((r) => r.lead.name === 'Demo Kafejnīca'), false, 'not in Ready to launch');
});

test('the guest login can open the demo café as its client, and only that one', async () => {
  const g = await (await post('/api/guest-login', {}, boss)).json();
  const step = await (await post('/api/login', { username: g.username, password: g.password })).json();
  const guest = cookieOf(await post('/api/login/mfa', { ticket: step.ticket, code: currentCode(g.mfa.secret) }));
  assert.equal((await post(`/api/workspaces/${demo.workspaceId}/view-as-client`, {}, guest)).status, 200);
  assert.equal((await post('/api/demo-client', {}, guest)).status, 403, 'only the owner makes or resets it');
});
