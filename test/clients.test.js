// Client logins see their own project only; demo pages carry the agency's watermark and guards.
process.env.DATABASE_PATH = ':memory:';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-clients';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';
process.env.PUBLIC_URL = 'https://agency.example';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { createApp } = await import('../src/server/app.js');
const { upsertLead, addOutput } = await import('../src/db/records.js');
const { db } = await import('../src/db/index.js');
const ws = await import('../src/workflow/workspaces.js');
const cl = await import('../src/workflow/clients.js');
const { SITES_DIR } = await import('../src/employees/common.js');
const { demoGuard } = await import('../src/employees/watermark.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

// Two clients, each with a workspace; the first has a draft.
const mk = (name, ref) => upsertLead({ name, category: 'cafe', address: 'Riga', source: 'test', source_ref: ref, email: `${ref}@example.com` }).lead;
const a = mk('Kafejnīca Ābele', 'a1');
const b = mk('Other Cafe', 'b1');
const wa = ws.ensureWorkspace(a.id);
const wb = ws.ensureWorkspace(b.id);
mkdirSync(join(SITES_DIR, 'abele-1'), { recursive: true });
writeFileSync(join(SITES_DIR, 'abele-1', 'draft-x.html'), '<html><head><meta name="robots" content="noindex, nofollow"><title>Ābele</title></head><body><h1>draft</h1></body></html>');
const o = addOutput({ task_id: null, agent: 'arturs', title: 'Draft', kind: 'site', client_slug: 'abele-1', path: '/sites/abele-1/draft-x.html', body: '{}', status: 'draft', lead_id: a.id });
db.prepare("UPDATE workspaces SET site_output_id = ?, status = 'Review', extra = ? WHERE id = ?").run(o.id, JSON.stringify({ slug: 'abele-1' }), wa.id);
ws.say(wa.id, 'Arturs', 'Internal: margins look off.');
ws.say(wa.id, 'Boss', 'Your draft is ready, have a look.', 'client');
ws.say(wb.id, 'Boss', 'Secret note for the other client.', 'client');

const login = async (username, password) => {
  const r = await fetch(base + '/api/client/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};

test('the Boss makes a login; the password is kept only as a hash and can be replaced or turned off', async () => {
  const first = cl.createClientLogin(wa.id);
  assert.equal(first.username, 'kafejnicaabele');
  assert.equal(first.password.length, 12);
  const row = db.prepare('SELECT * FROM client_accounts WHERE workspace_id = ?').get(wa.id);
  assert.ok(!JSON.stringify(row).includes(first.password));
  assert.equal((await login(first.username, 'wrong-password')).status, 401);
  const again = cl.createClientLogin(wa.id);
  assert.equal(again.username, first.username);
  assert.equal((await login(first.username, first.password)).status, 401, 'the old password stops working');
  assert.equal((await login(again.username, again.password)).status, 200);
  cl.setClientLogin(wa.id, false);
  assert.equal((await login(again.username, again.password)).status, 401);
  cl.setClientLogin(wa.id, true);
  assert.equal(cl.clientLoginInfo(wa.id).on, true);
});

test('a signed-in client sees their own project only, and cannot open the Boss pages', async () => {
  const { username, password } = cl.createClientLogin(wa.id);
  cl.createClientLogin(wb.id);
  const { cookie } = await login(username, password);
  const get = (p) => fetch(base + p, { headers: { cookie }, redirect: 'manual' });
  const p = await (await get('/api/client/project')).json();
  assert.equal(p.business, 'Kafejnīca Ābele');
  assert.equal(p.status, 'Review');
  const said = JSON.stringify(p);
  assert.ok(said.includes('Your draft is ready'));
  assert.ok(!said.includes('margins look off'), 'team notes stay inside');
  assert.ok(!said.includes('Secret note'), "another client's messages never show");
  assert.ok(!said.includes('a1@example.com'));
  // Boss pages and the Boss's API refuse the client's cookie.
  for (const path of ['/api/workspaces', `/api/workspaces/${wa.id}`, '/api/leads', '/api/tasks']) assert.equal((await get(path)).status, 401, path);
  assert.equal((await get('/app')).status, 302);
  assert.equal((await get('/sites/abele-1/draft-x.html')).status, 404, 'drafts only through their own preview');
  // Their draft, watermarked.
  const draft = await get('/client/preview/website');
  assert.equal(draft.status, 200);
  const html = await draft.text();
  assert.match(html, /class="os-wm"/);
  assert.match(html, /openstudio\.riga@gmail\.com/);
  assert.match(draft.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await get('/client/preview/menu')).status, 404);
  // A forged cookie gets nothing.
  assert.equal((await fetch(base + '/api/client/project', { headers: { cookie: 'os_client=eyJjIjoyfQ.forged' } })).status, 401);
});

test('suggestions and approval reach the workspace, where the plan uses them', async () => {
  const { username, password } = cl.createClientLogin(wa.id);
  const { cookie } = await login(username, password);
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const r = await (await post('/api/client/message', { kind: 'change', section: 'Menu', text: 'Please add our lunch offer.' })).json();
  assert.ok(r.messages.some((m) => m.who === 'You' && /Change request \(Menu\): Please add our lunch offer/.test(m.text)));
  assert.equal((await post('/api/client/message', { text: '' })).status, 400);
  const ok = await (await post('/api/client/approve', {})).json();
  assert.ok(ok.approvedAt);
  const w = ws.getWorkspace(wa.id);
  assert.ok(w.messages.some((m) => m.who === 'Client' && /lunch offer/.test(m.text)));
  assert.ok(w.extra.clientApprovedAt);
});

test('demo pages: watermark, guards and copyright; a business name cannot break out of the script', () => {
  const g = demoGuard({ host: 'agency.example', business: 'Bad </script><script>alert(1)</script>' });
  assert.match(g, /OpenSign AI · openstudio\.riga@gmail\.com/);
  assert.match(g, /contextmenu/);
  assert.match(g, /©/);
  assert.equal((g.match(/<\/script>/g) || []).length, 1, 'only the guard closes its own script');
});

test('the client corrects their contact details; bad ones are refused, good ones reach the site', async () => {
  const { username, password } = cl.createClientLogin(wa.id);
  const { cookie } = await login(username, password);
  const post = (body) => fetch(base + '/api/client/details', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ email: 'not-an-email' })).status, 400);
  assert.equal((await post({ phone: 'call me' })).status, 400);
  assert.equal((await post({ hours: { Mo: ['18:00', '08:00'] } })).status, 400);
  const r = await post({ phone: '+371 2000 1111', email: 'hello@abele.lv', instagram: '@abele', hours: { Mo: ['08:00', '18:00'], Tu: ['08:00', '18:00'], Su: null } });
  assert.equal(r.status, 200);
  const p = await r.json();
  assert.equal(p.contact.phone, '+371 2000 1111');
  assert.deepEqual(p.contact.hours.Mo, ['08:00', '18:00']);
  assert.equal(p.contact.hours.Su, null);
  assert.ok(p.messages.some((m) => /Updated their details: email, phone, opening hours, Instagram/.test(m.text)));
  // The lead's own email (where the agency writes) is untouched.
  assert.equal(db.prepare('SELECT email FROM leads WHERE id = ?').get(a.id).email, 'a1@example.com');
  // A site built now uses them.
  const { applyContact, getDetails } = await import('../src/employees/sitebuild.js');
  const spec = applyContact({ business: { name: 'Ābele', phone: '1', socials: [] } }, a, getDetails(a.id).contact);
  assert.equal(spec.business.phone, '+371 2000 1111');
  assert.equal(spec.business.hoursText, 'Mo 08:00-18:00; Tu 08:00-18:00; Su off');
  assert.ok(spec.business.socials.some((s) => s.url === 'https://www.instagram.com/abele'));
});
