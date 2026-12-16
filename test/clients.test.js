// Client logins see their own project only; demo pages carry the agency's watermark and guards.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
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

const login = async (email, password) => {
  const r = await fetch(base + '/api/client/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};

test('the Boss makes a login; the password is kept only as a hash and can be replaced or turned off', async () => {
  const first = cl.createClientLogin(wa.id);
  assert.equal(first.email, 'a1@example.com', "the business's own email is used when none is given");
  assert.equal(first.password.length, 12);
  const row = db.prepare('SELECT * FROM client_accounts WHERE workspace_id = ?').get(wa.id);
  assert.ok(!JSON.stringify(row).includes(first.password));
  assert.equal((await login(first.email, 'wrong-password')).status, 401);
  assert.equal((await login('A1@Example.com ', first.password)).status, 200, 'the email is matched without case or spaces');
  assert.equal((await login(first.username, first.password)).status, 200, 'older logins by username still work');
  const again = cl.createClientLogin(wa.id);
  assert.equal(again.email, first.email);
  assert.equal((await login(first.email, first.password)).status, 401, 'the old password stops working');
  assert.equal((await login(again.email, again.password)).status, 200);
  cl.setClientLogin(wa.id, false);
  assert.equal((await login(again.email, again.password)).status, 401);
  cl.setClientLogin(wa.id, true);
  assert.equal(cl.clientLoginInfo(wa.id).on, true);
});

test('a signed-in client sees their own project only, and cannot open the Boss pages', async () => {
  const { email, password } = cl.createClientLogin(wa.id);
  cl.createClientLogin(wb.id);
  const { cookie } = await login(email, password);
  const get = (p) => fetch(base + p, { headers: { cookie }, redirect: 'manual' });
  const p = await (await get('/api/client/project')).json();
  assert.equal(p.business, 'Kafejnīca Ābele');
  assert.equal(p.status, 'Review');
  const said = JSON.stringify(p);
  assert.ok(said.includes('Your draft is ready'));
  assert.ok(!said.includes('margins look off'), 'team notes stay inside');
  assert.ok(!said.includes('Secret note'), "another client's messages never show");
  assert.equal(p.signedInAs, 'a1@example.com', 'they see the email they sign in with');
  assert.ok(!said.includes('b1@example.com'), "another client's email never shows");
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
  const { email, password } = cl.createClientLogin(wa.id);
  const { cookie } = await login(email, password);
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
  assert.ok(p.messages.some((m) => /Changed their details: updated email, phone, opening hours, Instagram/.test(m.text)));
  // The lead's own email (where the agency writes) is untouched.
  assert.equal(db.prepare('SELECT email FROM leads WHERE id = ?').get(a.id).email, 'a1@example.com');
  // A site built now uses them.
  const { applyContact, getDetails } = await import('../src/employees/sitebuild.js');
  const spec = applyContact({ business: { name: 'Ābele', phone: '1', socials: [] } }, a, getDetails(a.id).contact);
  assert.equal(spec.business.phone, '+371 2000 1111');
  assert.equal(spec.business.hoursText, 'Mo 08:00-18:00; Tu 08:00-18:00; Su off');
  assert.ok(spec.business.socials.some((s) => s.url === 'https://www.instagram.com/abele'));
});

test('the Boss picks the email a client signs in with; two clients cannot share one', async () => {
  const made = cl.createClientLogin(wb.id, 'Owner@Other.lv');
  assert.equal(made.email, 'owner@other.lv');
  assert.throws(() => cl.setClientEmail(wb.id, 'a1@example.com'), /Another client already signs in with this email/);
  assert.throws(() => cl.setClientEmail(wb.id, 'not an email'), /does not look right/);
  cl.setClientEmail(wb.id, 'new@other.lv');
  assert.equal((await login('owner@other.lv', made.password)).status, 401, 'the old email stops working');
  assert.equal((await login('new@other.lv', made.password)).status, 200, 'the password stays');
  assert.equal(cl.clientLoginInfo(wb.id).email, 'new@other.lv');
});

test('the client removes details from their site, and can bring them back', async () => {
  const { email, password } = cl.createClientLogin(wa.id);
  const { cookie } = await login(email, password);
  const post = async (body) => (await fetch(base + '/api/client/details', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  await post({ phone: '+371 2000 1111', address: 'Lāčplēša iela 5, Rīga', instagram: '@abele' });
  const p = await post({ phone: '', address: '', instagram: '', showHours: false });
  assert.equal(p.contact.phone, '');
  assert.equal(p.contact.address, '', 'the map address does not come back either');
  assert.deepEqual(p.contact.removed.sort(), ['address', 'instagram', 'phone']);
  assert.equal(p.contact.showHours, false);
  assert.ok(p.messages.some((m) => /removed phone, address, Instagram, opening hours from their site/.test(m.text)));
  const { applyContact, getDetails } = await import('../src/employees/sitebuild.js');
  const site = applyContact({ business: { name: 'Ābele', phone: '1', address: 'Riga', hours: { 1: null }, handle: '@x', socials: [] } }, { ...a, instagram: 'abele' }, getDetails(a.id).contact);
  assert.equal(site.business.phone, '');
  assert.equal(site.business.address, '');
  assert.equal(site.business.noAddress, true);
  assert.equal(site.business.hours, null);
  assert.ok(!site.business.socials.some((s) => s.id === 'instagram'));
  const back = await post({ phone: '+371 2000 2222', showHours: true });
  assert.equal(back.contact.phone, '+371 2000 2222');
  assert.ok(!back.contact.removed.includes('phone'));
  assert.equal(back.contact.showHours, true);
});

test('the watermark is one corner badge, and older full-page ones are swapped for it', async () => {
  const g = demoGuard({ host: 'agency.example', business: 'Ābele' });
  assert.match(g, /<div class="os-wm" aria-hidden="true">© OpenSign AI · openstudio\.riga@gmail\.com<\/div>/);
  assert.match(g, /\.os-wm\{position:fixed;left:12px;bottom:12px/);
  assert.doesNotMatch(g, /background-repeat:repeat|inset:0/, 'nothing covers the whole page');
  const { withoutOldGuard } = await import('../src/employees/watermark.js');
  const old = '<html><head><meta name="robots" content="noindex"></head><body><h1>x</h1>\n<!-- This concept for X -->\n<style>.os-wm{inset:0;background-repeat:repeat}</style>\n<div class="os-wm" aria-hidden="true"></div><div class="os-wm-note" aria-hidden="true">n</div>\n<script>var a=1;</script></body></html>';
  const clean = withoutOldGuard(old);
  assert.doesNotMatch(clean, /os-wm|This concept/);
  assert.match(clean, /<h1>x<\/h1>/);
  assert.equal(withoutOldGuard(g), g, 'the new guard is left alone');
});

test('a new login is emailed to the client straight away, and says so when it cannot be', async () => {
  const { createServer } = await import('node:http');
  const got = [];
  const script = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => { const m = JSON.parse(body); got.push(m); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, to: m.to, test: false, threadId: 't', messageId: 'm' })); });
  }).listen(0, '127.0.0.1');
  await new Promise((r) => script.once('listening', r));
  const boss = (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: 'test-only-password' }) })).headers.get('set-cookie').split(';')[0];
  const make = (body) => fetch(`${base}/api/workspaces/${wa.id}/client-login`, { method: 'POST', headers: { cookie: boss, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  try {
    // Not set up: the login is still made, with the reason it was not emailed.
    delete process.env.MAIL_WEBHOOK_URL;
    const quiet = await make({ email: 'a1@example.com' });
    assert.equal(quiet.password.length, 12);
    assert.match(quiet.emailError, /not set up/);
    process.env.MAIL_WEBHOOK_URL = `http://127.0.0.1:${script.address().port}/`;
    process.env.MAIL_WEBHOOK_SECRET = 'test-only-mail-secret-0123456789';
    const r = await make({ email: 'a1@example.com' });
    assert.deepEqual(r.emailed, { to: 'a1@example.com', test: false });
    const m = got.at(-1);
    assert.equal(m.action, 'send');
    assert.equal(m.direct, true, 'a login goes to the client even while the script is in test mode');
    assert.equal(m.to, 'a1@example.com');
    assert.match(m.text, /https:\/\/agency\.example\/client/);
    assert.match(m.text, new RegExp(`Email: a1@example.com\\nPassword: ${r.password}`));
    assert.equal((await login('a1@example.com', r.password)).status, 200, 'the emailed password works');
    // Each email gets its own key, so the script never takes a new password for one it already sent.
    const again = await make({ email: 'a1@example.com' });
    assert.notEqual(got.at(-1).key, m.key);
    assert.ok(again.emailed);
    // Asked not to email: nothing goes out.
    const n = got.length;
    await make({ email: 'a1@example.com', send: false });
    assert.equal(got.length, n);
    assert.ok(ws.getWorkspace(wa.id).messages.some((x) => x.text === 'Emailed the client login to a1@example.com.' && x.audience === 'team'));
  } finally {
    delete process.env.MAIL_WEBHOOK_URL;
    delete process.env.MAIL_WEBHOOK_SECRET;
    script.close();
  }
});

test('the client sets up a profile once; it is there at every sign-in, and the Boss sees it', async () => {
  const { email, password } = cl.createClientLogin(wa.id);
  const go = async () => {
    const { cookie } = await login(email, password);
    return (path, body) => fetch(base + path, body ? { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { cookie } });
  };
  let req = await go();
  assert.equal((await (await req('/api/client/project')).json()).profile, null, 'nothing until they set it up');
  assert.equal((await req('/api/client/profile', { fullName: 'A' })).status, 400, 'a name is needed');
  assert.equal((await req('/api/client/profile', { fullName: 'Anna Bērziņa', preferred: 'whatsapp' })).status, 400, 'WhatsApp needs a phone number');
  const r = await req('/api/client/profile', { fullName: 'Anna Bērziņa', role: 'Owner', phone: '+371 2000 1234', preferred: 'whatsapp', language: 'Latvian', company: { legalName: 'SIA Ābele', regNumber: '40003000000', city: 'Rīga' } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).profile.company.vatNumber, undefined, 'no VAT number is asked for');
  // Signed out and in again: still there.
  req = await go();
  const p = await (await req('/api/client/project')).json();
  assert.equal(p.profile.fullName, 'Anna Bērziņa');
  assert.equal(p.profile.company.country, 'Latvia');
  assert.equal(cl.clientLoginInfo(wa.id).profile.preferred, 'whatsapp', 'the Boss sees it');
  assert.ok(ws.getWorkspace(wa.id).messages.some((m) => /Set up their profile: Anna Bērziņa, owner, SIA Ābele/.test(m.text)));
  await req('/api/client/profile', { fullName: 'Anna Bērziņa', role: 'Manager' });
  assert.ok(ws.getWorkspace(wa.id).messages.some((m) => /Updated their profile/.test(m.text)));
});

test('the client changes their own password; the old one stops working', async () => {
  const { email, password } = cl.createClientLogin(wb.id, 'pw-owner@other.lv');
  const { cookie } = await login(email, password);
  const change = (current, next) => fetch(base + '/api/client/password', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ current, next }) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.match((await change('wrong-password', 'a-new-password-1')).body.error, /current password is not right/);
  assert.match((await change(password, 'short')).body.error, /at least 10/);
  assert.match((await change(password, 'pw-owner-2024!')).body.error, /email name/);
  assert.equal((await change(password, 'Riga-terrace-77')).status, 200);
  assert.equal((await login(email, password)).status, 401, 'the old password no longer works');
  assert.equal((await login(email, 'Riga-terrace-77')).status, 200);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM client_accounts WHERE email = ?').get(email)).includes('Riga-terrace-77'), 'kept only as a hash');
});

test('plans and payment: the client chooses a plan and asks for a quote; the Boss confirms and quotes', async () => {
  const { email, password } = cl.createClientLogin(wb.id, 'plans-owner@other.lv');
  const { cookie } = await login(email, password);
  const c = (path, body) => fetch(base + path, body ? { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { cookie } }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const plans = (await c('/api/client/plans')).body;
  assert.deepEqual(Object.values(plans.plans).map((p) => [p.name, p.price]), [['Starter', 10.99], ['Pro', 24.99], ['Business', 59.99]]);
  assert.equal(plans.current, null);
  assert.equal((await c('/api/client/plans', { plan: 'gold' })).status, 400);
  const chosen = (await c('/api/client/plans', { plan: 'pro' })).body;
  assert.deepEqual([chosen.current.id, chosen.current.status], ['pro', 'requested']);
  assert.equal((await c('/api/client/quotes', { needs: 'short' })).status, 400);
  const asked = (await c('/api/client/quotes', { needs: 'An online shop for our cakes, with delivery in Riga', budget: '800 €', deadline: 'March' })).body;
  const q = asked.quotes[0];
  assert.equal(q.status, 'requested');
  assert.equal((await c(`/api/client/quotes/${q.id}`, { accept: true })).status, 400, 'nothing to accept before the quote is written');
  // The Boss.
  const boss = (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: 'test-only-password' }) })).headers.get('set-cookie').split(';')[0];
  const b = (method, path, body) => fetch(base + path, { method, headers: { cookie: boss, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.equal((await b('POST', `/api/workspaces/${wb.id}/quotes/${q.id}`, { price: 'abc', description: 'Shop and delivery' })).status, 400);
  assert.equal((await b('POST', `/api/workspaces/${wb.id}/quotes/${q.id}`, { price: '750,50', description: 'Online shop with 30 products and delivery booking' })).body.quotes[0].price, 750.5);
  assert.equal((await b('PUT', `/api/workspaces/${wb.id}/plan`, { status: 'active' })).body.current.status, 'active');
  // The client sees both, and accepts the quote.
  const after = (await c(`/api/client/quotes/${q.id}`, { accept: true })).body;
  assert.equal(after.quotes[0].status, 'accepted');
  assert.deepEqual([after.current.id, after.current.status], ['pro', 'active']);
  const msgs = ws.getWorkspace(wb.id).messages.map((m) => m.text);
  assert.ok(msgs.some((t) => /Chose the Pro plan \(€24\.99 a month\)/.test(t)));
  assert.ok(msgs.some((t) => /Your quote is ready: €750\.50/.test(t)));
  assert.ok(msgs.some((t) => /Accepted the quote of €750\.50/.test(t)));
});
