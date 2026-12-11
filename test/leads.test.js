// Lead checks: needs, evidence, safety. No network.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-leads';
process.env.OVERPASS_URL = 'https://overpass.invalid/';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { judge, guessDomains, pageMatches, domainFromEmail, isSocial, cleanUrl, isPrivateAddress, assess } = await import('../src/employees/sitecheck.js');
const { runAndris } = await import('../src/employees/andris.js');
const { listLeads, upsertLead, updateLead } = await import('../src/db/records.js');
const { createTask } = await import('../src/workflow/tasks.js');
const page = (html, o = {}) => ({ status: 200, url: 'https://x.lv/', ms: 300, html: html + '<p>' + 'word '.repeat(80) + '</p>', ...o });
const GOOD = '<title>X</title><meta name="viewport" content="x">';

test('needs come with evidence, and good or unreadable pages are left alone', () => {
  assert.equal(judge(page(GOOD + '<a href="/book">Book</a>'), 'cafe'), null);
  assert.equal(judge(page(GOOD), 'cafe').need, 'No online booking found');
  assert.equal(judge(page(GOOD), 'shoes'), null);
  assert.match(judge(page('<title>X</title>', { url: 'http://x.lv/' }), 'cafe').evidence, /https.*phones/);
  assert.equal(judge(page('', { status: 404 }), 'cafe').need, 'Website does not open');
  assert.equal(judge(page('', { status: 403 }), 'cafe'), null);
  assert.equal(judge({ status: 200, url: 'https://x.lv/', ms: 1, html: '<div id="root"></div><script src="a.js"></script>' }, 'cafe'), null);
});

test('email domains, social pages and addresses are understood', async () => {
  assert.equal(domainFromEmail('info@shop.lv'), 'shop.lv');
  assert.equal(domainFromEmail('a@gmail.com'), null);
  assert.equal(domainFromEmail('a@inbox.lv'), null);
  assert.equal(isSocial('https://www.facebook.com/x'), true);
  assert.equal(isSocial('https://notfacebook.com/'), false);
  assert.equal(cleanUrl('shop.lv'), 'https://shop.lv/');
  assert.equal((await assess({ category: 'cafe', website: 'https://facebook.com/x' })).need, 'Only a social page');
  assert.equal((await assess({ category: 'cafe', phone: '1' })).need, 'No website found');
});

test('a guessed address counts only when the page matches the business', () => {
  assert.deepEqual(guessDomains('Sviesta pika'), ['sviestapika.lv', 'sviestapika.com', 'sviesta-pika.lv', 'sviestapikariga.lv']);
  assert.deepEqual(guessDomains('Mio'), []);
  const b = { name: 'Pīrādziņi', phone: '+371 2912 3456', address: 'Rūpniecības iela 11, Rīga' };
  assert.equal(pageMatches('<p>Zvaniet: 29 123 456</p>', b), true);
  assert.equal(pageMatches('<h1>Piradzini</h1> Rupniecibas iela', b), true);
  assert.equal(pageMatches('<h1>Pīrādziņi</h1> in Berlin', b), false);
  assert.equal(pageMatches('Other shop', { name: 'Mio' }), false);
});

test('the checker never visits private addresses', async () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0', '100.64.0.1']) assert.equal(isPrivateAddress(ip), true, ip);
  assert.equal(isPrivateAddress('8.8.8.8'), false);
  const a = await assess({ category: 'cafe', website: 'http://127.0.0.1/' });
  assert.match(a.evidence, /did not open/);
});

test('Andris keeps independent, contactable, new businesses with a need', async (t) => {
  const el = (id, name, tags) => ({ type: 'node', id, lat: 1, lon: 1, tags: { amenity: 'cafe', name, ...tags } });
  const elements = [el(1, 'Solo', { phone: '+371 1' }), el(2, 'NoContact', {}), el(3, 'Chain', { phone: '1' }), el(4, 'Chain', { phone: '2' }), el(5, 'Chain', { phone: '3' }), el(6, 'Face', { website: 'https://facebook.com/face', phone: '4' }), el(7, 'Known', { phone: '5' })];
  // Every web page is unreachable here; only the map answers.
  t.mock.method(globalThis, 'fetch', async (u) => { if (!String(u).includes('overpass.invalid')) throw new Error('offline'); return new Response(JSON.stringify({ elements })); });
  upsertLead({ name: 'Known', source: 'OpenStreetMap', source_ref: 'osm:node/7' });
  const r = await runAndris(createTask({ title: 'Find 20 cafes in Riga', agent: 'Andris' }));
  assert.match(r.summary, /Found 2 real businesses/);
  const got = listLeads().filter((l) => l.need);
  assert.deepEqual(got.map((l) => [l.name, l.need, l.score]).sort(), [['Face', 'Only a social page', 'High'], ['Solo', 'No website found', 'Medium']]);
  assert.ok(got.every((l) => l.evidence && l.checked_at));
});

test('checking again respects people who must not be contacted', async () => {
  const l = upsertLead({ name: 'Quiet', source: 't', source_ref: 't:1', phone: '1' }).lead;
  updateLead(l.id, { status: 'Do not contact' });
  await runAndris(createTask({ title: 'Check leads again', agent: 'Andris' }));
  const now = listLeads({ q: 'Quiet' })[0];
  assert.equal(now.status, 'Do not contact');
  assert.equal(now.need, null);
  assert.equal(listLeads({ q: 'Known' })[0].need, 'No website found');
});
