// The client's "My business" dashboard: their name and words, menu and photos go straight onto their pages.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-content';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';
process.env.PUBLIC_URL = 'https://agency.example';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { createApp } = await import('../src/server/app.js');
const { upsertLead, addOutput, getOutput } = await import('../src/db/records.js');
const { db } = await import('../src/db/index.js');
const ws = await import('../src/workflow/workspaces.js');
const cl = await import('../src/workflow/clients.js');
const { SITES_DIR } = await import('../src/employees/common.js');
const { renderCinematic } = await import('../src/employees/cinematic.js');
const { subjectPhotos, dishSubject } = await import('../src/photos/dishes.js');
const { writeFile } = await import('../src/employees/common.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const spec = JSON.parse(readFileSync(new URL('./fixtures/cinematic-spec.json', import.meta.url)));
const lead = upsertLead({ name: 'Kafejnīca Ābele', category: 'cafe', address: 'Riga', source: 'test', source_ref: 'c1', email: 'owner@abele.lv' }).lead;
const other = upsertLead({ name: 'Other', category: 'cafe', address: 'Riga', source: 'test', source_ref: 'c2' }).lead;
writeFile(join(SITES_DIR, spec.slug), 'draft-1.html', renderCinematic(spec));
const o = addOutput({ task_id: null, agent: 'arturs', kind: 'site', title: 'Site', body: JSON.stringify(spec, null, 2), path: `/sites/${spec.slug}/draft-1.html`, lead_id: lead.id, client_slug: spec.slug, status: 'draft' });
const w = ws.ensureWorkspace(lead.id);
db.prepare("UPDATE workspaces SET site_output_id = ?, status = 'Review', extra = ? WHERE id = ?").run(o.id, JSON.stringify({ slug: spec.slug }), w.id);
const page = () => readFileSync(join(SITES_DIR, spec.slug, 'draft-1.html'), 'utf8');
const now = () => JSON.parse(getOutput(o.id).body);
// A 1x1 PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const { email, password } = cl.createClientLogin(w.id);
const cookie = (await fetch(base + '/api/client/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).headers.get('set-cookie').split(';')[0];
const post = async (path, body) => { const r = await fetch(base + path, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

test('the dashboard shows what is on the site now, ours and theirs', async () => {
  const c = await (await fetch(base + '/api/client/content', { headers: { cookie } })).json();
  assert.equal(c.hasSite, true);
  assert.equal(c.nameOurs, 'Kafejnīca Ābele');
  assert.equal(c.texts.find((t) => t.key === 'heroTitle').ours, spec.copy.heroTitle);
  assert.equal(c.signatures.length, 4);
  assert.equal(c.menuIsSample, true);
  assert.equal(c.menu.length, spec.menu.length);
});

test('their name and words go onto the page at once; an emptied box shows ours again', async () => {
  const r = await post('/api/client/texts', { name: 'Ābele Bakery', copy: { heroTitle: 'Warm buns daily' }, signatures: [{ title: 'Rye bun', price: '€3' }] });
  assert.equal(r.status, 200);
  assert.equal(now().business.name, 'Ābele Bakery');
  assert.match(page(), /Warm buns daily/);
  assert.match(page(), /Rye bun/);
  assert.equal(now().copy.signatures[0].text, spec.copy.signatures[0].text, 'what they left empty stays as we wrote it');
  await post('/api/client/texts', { name: '', copy: {}, signatures: [] });
  assert.equal(now().business.name, 'Kafejnīca Ābele');
  assert.equal(now().copy.heroTitle, spec.copy.heroTitle);
  assert.ok(ws.getWorkspace(w.id).messages.some((m) => /Changed the name and words on their site \(name: Ābele Bakery\)/.test(m.text)));
});

test('their menu replaces our sample; clearing it brings ours back', async () => {
  const menu = [{ category: 'Coffee', items: [{ name: 'Flat white', desc: 'Oat milk on request', price: 3.5 }, { name: 'Espresso', price: 2 }] }];
  const r = await post('/api/client/menu', { menu });
  assert.equal(r.status, 200);
  assert.equal(r.body.menuIsSample, false);
  assert.deepEqual(now().menu.map((c) => c.items.map((i) => [i.name, i.price])), [[['Flat white', 3.5], ['Espresso', 2]]]);
  assert.equal(now().menuSample, false);
  assert.match(page(), /Flat white/);
  // Each item they typed gets the photo of what it is called.
  const isOf = (subject, src) => subjectPhotos(subject).some((p) => p.src === src);
  const [flat, esp] = now().menu[0].items;
  assert.ok(isOf('cappuccino', flat.photo), `a flat white shows coffee: ${flat.photo}`);
  assert.ok(isOf('espresso', esp.photo), 'an espresso shows an espresso');
  await post('/api/client/menu', { menu: [] });
  assert.equal(now().menuSample, true);
  assert.deepEqual(now().menu.map((c) => c.category), spec.menu.map((c) => c.category));
  // Our menu comes back with each item pictured as what it is called (a wrong old photo is not kept).
  assert.ok(now().menu[0].items.every((i) => !i.photo || subjectPhotos(dishSubject(i.name) || dishSubject(i.desc) || dishSubject(now().menu[0].category)).some((p) => p.src === i.photo)));
});

test('their photos go where they fit, and a removed one leaves no gap', async () => {
  const before = now().photos.hero.shot1.src;
  const r = await post('/api/client/photos', { role: 'hero', dataUrl: PNG });
  assert.equal(r.status, 200);
  const ph = r.body.photos[0];
  assert.equal(now().photos.hero.shot1.src, ph.src);
  assert.match(ph.src, /^\/media\/[0-9a-f]{32}$/, 'a long random address, not a number');
  assert.equal(now().video, null, 'their opening photo shows instead of our video');
  assert.ok(page().includes(ph.src));
  assert.equal((await post('/api/client/photos', { role: 'menu', dataUrl: PNG })).status, 400, 'a dish photo needs the dish name');
  await post('/api/client/photos', { role: 'menu', alt: 'Flat white', dataUrl: PNG });
  await post(`/api/client/photos/${ph.id}/remove`, {});
  assert.equal(now().photos.hero.shot1.src, before, 'the opening photo goes back to ours');
  assert.deepEqual(now().video, spec.video, 'and our opening video comes back');
  // Someone else's photo is not theirs to remove.
  const theirs = db.prepare("INSERT INTO media(kind, role, lead_id, mime, data, created_at) VALUES('photo','photo',?,'image/png','x',datetime())").run(other.id).lastInsertRowid;
  assert.equal((await post(`/api/client/photos/${theirs}/remove`, {})).status, 400);
  assert.ok(db.prepare('SELECT 1 FROM media WHERE id = ?').get(theirs));
});

test('once online, their changes go onto the live pages', async () => {
  db.prepare("UPDATE workspaces SET status = 'Published' WHERE id = ?").run(w.id);
  await post('/api/client/texts', { name: 'Ābele Live', copy: {}, signatures: [] });
  assert.match(readFileSync(join(SITES_DIR, spec.slug, 'index.html'), 'utf8'), /Ābele Live/);
});

test('their logo replaces the name at the top of the page', async () => {
  db.prepare("UPDATE workspaces SET status = 'Review' WHERE id = ?").run(w.id);
  const r = await post('/api/client/photos', { role: 'logo', alt: 'Logo', dataUrl: PNG });
  const logo = r.body.photos.find((p) => p.role === 'logo');
  assert.equal(now().business.logo, logo.src);
  assert.ok(page().includes(`class="nav__logo nav__logo--img"><img src="${logo.src}"`));
  await post(`/api/client/photos/${logo.id}/remove`, {});
  assert.equal(now().business.logo, null);
  assert.doesNotMatch(page(), /nav__logo--img/);
});

test('after a test, the Boss resets the workspace: login, messages, photos, details and emails go; the website stays', async () => {
  const { resetPreview, resetWorkspace } = await import('../src/workflow/reset.js');
  await post('/api/client/texts', { name: 'Test Name', copy: { heroTitle: 'Test title' }, signatures: [] });
  await post('/api/client/details', { phone: '+371 2999 9999' });
  await post('/api/client/photos', { role: 'interior', dataUrl: PNG });
  const mail = addOutput({ task_id: null, agent: 'elina', kind: 'outreach', title: 'Email', body: 'Subject: Hi\n\nHello', lead_id: lead.id, status: 'sent' });
  db.prepare('INSERT INTO sent_messages(output_id, lead_id, to_addr, test, sent_at) VALUES(?,?,?,1,datetime())').run(mail.id, lead.id, 'owner@abele.lv');
  const p = resetPreview(w.id);
  assert.equal(p.login, 1);
  assert.ok(p.messages > 3 && p.photos >= 1 && p.emails >= 1);
  assert.deepEqual(p.details.sort(), ['contact details', 'name and words']);
  assert.throws(() => resetWorkspace(w.id, { confirm: 'yes' }), /Type RESET/);
  resetWorkspace(w.id, { confirm: 'RESET' });
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  assert.equal(n('SELECT COUNT(*) n FROM client_accounts WHERE workspace_id = ?', w.id), 0);
  assert.deepEqual(ws.getWorkspace(w.id).messages.map((m) => m.who), ['Mara'], 'only the note that it was reset');
  assert.equal(n("SELECT COUNT(*) n FROM media WHERE lead_id = ? AND source = 'Uploaded by the owner in their workspace'", lead.id), 0);
  assert.equal(n('SELECT COUNT(*) n FROM sent_messages WHERE lead_id = ?', lead.id), 0);
  assert.equal(getOutput(mail.id), null);
  assert.equal(n("SELECT COUNT(*) n FROM outputs WHERE id = ? AND kind = 'site'", o.id), 1, 'the website stays');
  assert.equal(now().business.name, 'Kafejnīca Ābele');
  assert.equal(now().copy.heroTitle, spec.copy.heroTitle);
  assert.notEqual(now().business.phone, '+371 2999 9999');
  assert.doesNotMatch(page(), /Test title|2999 9999/);
  assert.equal(ws.getWorkspace(w.id).extra.welcomedAt, undefined, 'the next client login is welcomed again');
});

test('photos: the random address works for anyone, the number only for the signed-in Boss', async () => {
  const again = cl.createClientLogin(w.id);
  const c2 = (await fetch(base + '/api/client/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: again.email, password: again.password }) })).headers.get('set-cookie').split(';')[0];
  const r = await (await fetch(base + '/api/client/photos', { method: 'POST', headers: { cookie: c2, 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'photo', alt: 'Terrace', dataUrl: PNG }) })).json();
  const ph = r.photos.find((p) => p.alt === 'Terrace');
  assert.equal((await fetch(base + ph.src)).status, 200);
  assert.equal((await fetch(`${base}/media/${ph.id}`)).status, 404, 'nobody can walk through the numbers');
  assert.equal((await fetch(`${base}/media/${'0'.repeat(32)}`)).status, 404);
  const boss = (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: 'test-only-password' }) })).headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${base}/media/${ph.id}`, { headers: { cookie: boss } })).status, 200);
});

test('old numbered photo addresses in stored pages are moved to the random ones, once', async () => {
  const { upgradeMediaAddresses } = await import('../src/photos/library.js');
  const id = Number(db.prepare("INSERT INTO media(kind, role, lead_id, mime, data, created_at) VALUES('photo','photo',?,'image/png','eA==',datetime())").run(lead.id).lastInsertRowid);
  const out = addOutput({ task_id: null, agent: 'arturs', kind: 'site', title: 'Old', body: JSON.stringify({ photos: { story: `/media/${id}`, other: `/media/${id}0` } }), path: '/sites/old/', lead_id: lead.id, client_slug: 'old-site', status: 'approved' });
  db.prepare("INSERT INTO files(path, content, updated_at) VALUES('sites/old-site/index.html', ?, datetime())").run(`<img src="/media/${id}">`);
  const written = [];
  assert.ok(upgradeMediaAddresses((p, c) => written.push([p, c])) >= 2);
  const token = db.prepare('SELECT token FROM media WHERE id = ?').get(id).token;
  assert.match(token, /^[0-9a-f]{32}$/);
  assert.equal(JSON.parse(getOutput(out.id).body).photos.story, `/media/${token}`);
  assert.equal(JSON.parse(getOutput(out.id).body).photos.other, `/media/${id}0`, 'only whole numbers that are photos');
  assert.equal(db.prepare("SELECT content FROM files WHERE path = 'sites/old-site/index.html'").get().content, `<img src="/media/${token}">`);
  assert.deepEqual(written, [['sites/old-site/index.html', `<img src="/media/${token}">`]]);
  // A random address that starts with digits is never mistaken for a numbered one.
  const digits = `/media/${id}${'a'.repeat(32 - String(id).length)}`;
  db.prepare("INSERT INTO files(path, content, updated_at) VALUES('sites/old-site/b.html', ?, datetime())").run(`<img src="${digits}">`);
  assert.equal(upgradeMediaAddresses(), 0, 'a second run changes nothing');
  assert.equal(db.prepare("SELECT content FROM files WHERE path = 'sites/old-site/b.html'").get().content, `<img src="${digits}">`);
});
