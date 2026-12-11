// The client's live studio: a welcome, their website in the page, and changes Arturs makes while they watch.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-studio';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';
process.env.PUBLIC_URL = 'https://agency.example';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const { createApp } = await import('../src/server/app.js');
const { upsertLead, addOutput } = await import('../src/db/records.js');
const { db, nowIso } = await import('../src/db/index.js');
const ws = await import('../src/workflow/workspaces.js');
const cl = await import('../src/workflow/clients.js');
const studio = await import('../src/workflow/studio.js');
const { SITES_DIR, writeFile } = await import('../src/employees/common.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

// Laristita has the demo site the agency made (at its own address), and a workspace without a site yet.
const lead = upsertLead({ name: 'Laristita', category: 'cafe', address: 'Riga', source: 'test', source_ref: 'l1', email: 'owner@laristita.lv' }).lead;
writeFile(join(SITES_DIR, 'laristita'), 'index.html', '<html><head><meta name="robots" content="noindex, nofollow"><title>Laristita</title></head><body><h1>Laristita demo</h1></body></html>');
const spec = { template: 'cinematic', slug: 'laristita', demo: true, brand: { colors: { bg: '#111111', bg2: '#111111', ink: '#ffffff', muted: '#aaaaaa', accent: '#d98a4b', accent2: '#f2c48d' } }, layout: { order: ['story', 'menu', 'reserve'], hidden: [], custom: [] } };
addOutput({ task_id: null, agent: 'arturs', kind: 'site', title: 'Demo site: Laristita', body: JSON.stringify(spec, null, 2), path: '/sites/laristita/', lead_id: lead.id, client_slug: 'laristita', status: 'approved' });
const w = ws.ensureWorkspace(lead.id);

const signIn = async () => {
  const { email, password } = cl.createClientLogin(w.id);
  const r = await fetch(base + '/api/client/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return (path, body) => fetch(base + path, body ? { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { cookie } });
};

test('on first sign-in Arturs welcomes the client, and the demo site we made shows in their page', async () => {
  const go = await signIn();
  const p = await (await go('/api/client/project')).json();
  const hello = p.messages.filter((m) => /^Welcome, Laristita!/.test(m.text));
  assert.equal(hello.length, 1);
  assert.equal(hello[0].who, 'Arturs');
  assert.ok(p.drafts.some((d) => d.key === 'website'), 'the demo site is linked to the workspace');
  assert.equal(p.canChangeLive, true);
  // Once only.
  const again = await (await go('/api/client/project')).json();
  assert.equal(again.messages.filter((m) => /^Welcome/.test(m.text)).length, 1);
  // The preview opens inside their page (same site only), watermarked.
  const r = await go('/client/preview/website');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  assert.match(await r.text(), /Laristita demo[\s\S]*class="os-wm"/);
});

test('without the AI, a live change goes to the team and the client is told so', async () => {
  const go = await signIn();
  const p = await (await go('/api/client/live', { text: 'Make the background dark green' })).json();
  assert.equal(p.studio.state, 'done');
  assert.ok(p.messages.some((m) => m.who === 'You' && /Make the background dark green/.test(m.text)));
  assert.ok(p.messages.some((m) => m.who === 'Arturs' && /passed this to the team/.test(m.text)));
  const team = ws.getWorkspace(w.id).messages.filter((m) => m.audience === 'team').map((m) => m.text);
  assert.ok(team.some((t) => /did not make live: "Make the background dark green"/.test(t)));
  assert.equal((await go('/api/client/live', { text: 'x' })).status, 400, 'an empty request is refused');
});

test('a published site is not changed live', async () => {
  const go = await signIn();
  db.prepare("UPDATE workspaces SET status = 'Published' WHERE id = ?").run(w.id);
  const p = await (await go('/api/client/live', { text: 'New photos please' })).json();
  assert.equal(p.canChangeLive, false);
  assert.ok(p.messages.some((m) => /online now, so I have passed this to the team/.test(m.text)));
  db.prepare("UPDATE workspaces SET status = 'Collecting' WHERE id = ?").run(w.id);
});

test('colours and sections change as asked, with text kept readable', () => {
  const r = studio.applyDesign(spec, { accent: '#2e7d32', background: '#f7f3ea', hide: ['reserve', 'nonsense'], show: ['trail'] });
  assert.deepEqual(r.did, ['Changing the colours', 'Arranging the sections']);
  assert.equal(r.spec.brand.colors.bg, '#f7f3ea');
  assert.equal(r.spec.brand.colors.ink, '#1c1612', 'dark text on a light background');
  assert.match(r.spec.brand.colors.accent, /^#[0-9a-f]{6}$/i);
  assert.deepEqual(r.spec.layout.hidden, ['reserve']);
  assert.ok(r.spec.layout.order.includes('trail'));
  assert.deepEqual(studio.applyDesign(spec, { accent: 'green', hide: [] }).did, [], 'only real colours and sections');
  assert.equal(spec.layout.hidden.length, 0, 'the old spec is not changed');
});

test('a change that stopped half-way (server restarted) does not block the next one', () => {
  const extra = ws.getWorkspace(w.id).extra;
  db.prepare('UPDATE workspaces SET extra = ? WHERE id = ?').run(JSON.stringify({ ...extra, live: { state: 'working', at: new Date(Date.now() - 3600e3).toISOString(), steps: [] } }), w.id);
  assert.equal(studio.liveState(w.id).state, 'failed');
});

test('a draft that already carries the watermark opens in the preview too', async () => {
  const { demoGuard } = await import('../src/employees/watermark.js');
  writeFile(join(SITES_DIR, 'laristita'), 'index.html', `<html><head><meta name="robots" content="noindex, nofollow"><title>Laristita</title></head><body><h1>Built with its mark</h1>${demoGuard({ host: 'agency.example', business: 'Laristita' })}</body></html>`);
  const go = await signIn();
  const r = await go('/client/preview/website');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Built with its mark/);
});

test('Arturs knows which photos exist: theirs by name, the library by subject, and their logo', () => {
  const mine = [{ role: 'menu', alt: 'Cola', src: '/media/1' }];
  assert.equal(studio.hasPhotoFor('Coca-Cola', mine), true, 'their own photo named Cola');
  assert.equal(studio.hasPhotoFor('Coca-Cola', []), false, 'no cola in the library: he must ask');
  assert.equal(studio.hasPhotoFor('Cappuccino', []), true, 'the library has coffee');
  assert.equal(studio.hasPhotoFor('our logo', []), false);
  assert.equal(studio.hasPhotoFor('our logo', [{ role: 'logo', alt: 'Logo', src: '/media/2' }]), true);
});

test('a favourite gets the photo named for it, and the logo goes on the page', () => {
  const s = { copy: { signatures: [{ title: 'Espresso' }, { title: 'Cola' }] }, photos: { hero: { shot1: { src: 'lib-hero' } }, signatures: ['lib-1', 'lib-2'], story: 'lib-story', social: [], trail: [], process: [] }, business: { name: 'X' }, menu: [], video: { src: 'v.mp4' } };
  ws.placeOwnPhotos(s, [{ role: 'menu', alt: 'Cola', src: '/media/9' }, { role: 'logo', alt: 'Logo', src: '/media/7' }]);
  assert.deepEqual(s.photos.signatures, ['lib-1', '/media/9'], 'Cola gets the Cola photo, not the first card');
  assert.equal(s.business.logo, '/media/7');
});
