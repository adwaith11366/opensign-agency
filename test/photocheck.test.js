// The photo check: every favourite card and menu item shows what it is called, whatever path made the page.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-photocheck';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { auditPhotos } = await import('../src/photos/audit.js');
const { subjectPhotos } = await import('../src/photos/dishes.js');
const { renderCinematic } = await import('../src/employees/cinematic.js');
const { addOutput, upsertLead, getOutput } = await import('../src/db/records.js');
const { SITES_DIR } = await import('../src/employees/common.js');
const { checkAllSitePhotos } = await import('../src/workflow/photocheck.js');

const isOf = (subject, src) => subjectPhotos(subject).some((p) => p.src === src);
const fixture = JSON.parse(readFileSync(new URL('./fixtures/cinematic-spec.json', import.meta.url)));
// Like the Brēmenes Muzikanti site: four favourites, each on a picture of something else.
const wrong = [subjectPhotos('restaurant-dining-room')[0].src, subjectPhotos('restaurant-table')[0].src, subjectPhotos('fish-dish')[0].src, subjectPhotos('steak')[0].src];
const bremenes = {
  ...fixture, slug: 'bremenes',
  business: { ...fixture.business, name: 'Brēmenes Muzikanti' },
  copy: { ...fixture.copy, signatures: [{ title: 'Hearty Burgers', text: 'Juicy.' }, { title: 'Classic Pastas', text: 'Made fresh.' }, { title: 'Fresh Salads', text: 'Crisp.' }, { title: 'Artisan Coffee', text: 'Brewed to highlight aroma and taste.' }] },
  photos: { ...fixture.photos, signatures: wrong },
  menu: [{ category: 'Drinks', items: [{ name: 'House wine', desc: 'pairs well with our pasta', photo: subjectPhotos('pasta')[0].src }] }, { category: 'Pasta', items: [{ name: 'Penne', desc: '', photo: subjectPhotos('cappuccino')[0].src }] }],
};

test('each favourite card and menu item ends up showing what it is called', () => {
  const { spec, fixed } = auditPhotos(bremenes);
  const [a, b, c, d] = spec.photos.signatures;
  assert.ok(isOf('burger', a), 'Hearty Burgers shows burgers');
  assert.ok(isOf('pasta', b), 'Classic Pastas shows pasta');
  assert.ok(isOf('salad', c), 'Fresh Salads shows salad');
  assert.ok(isOf('cappuccino', d), 'Artisan Coffee shows coffee');
  assert.ok(isOf('red-wine', spec.menu[0].items[0].photo), 'the wine shows wine');
  assert.ok(isOf('pasta', spec.menu[1].items[0].photo), 'the penne shows pasta');
  assert.equal(fixed.length, 6);
  assert.equal(new Set(spec.photos.signatures).size, 4, 'no picture twice');
  assert.deepEqual(auditPhotos(bremenes).spec.photos, spec.photos, 'the same site always gets the same pictures');
  assert.deepEqual(auditPhotos(spec).fixed, [], 'a checked site needs nothing more');
});

test("the business's own photos stay, and a name that says no dish keeps its picture", () => {
  const s = { ...bremenes, copy: { ...bremenes.copy, signatures: [{ title: 'Hearty Burgers' }, { title: "Chef's choice" }] }, photos: { ...bremenes.photos, signatures: ['/media/0123456789abcdef0123456789abcdef', wrong[1]] }, menu: [] };
  const { spec } = auditPhotos(s);
  assert.deepEqual(spec.photos.signatures, ['/media/0123456789abcdef0123456789abcdef', wrong[1]]);
});

test('every page drawn is checked: the website shows the right pictures', () => {
  const html = renderCinematic(bremenes);
  for (const src of wrong) assert.ok(!html.includes(src), `a wrong picture is not on the page: ${src}`);
});

test('at start-up, sites made before the check are corrected and their pages drawn again', () => {
  const lead = upsertLead({ name: 'Brēmenes Muzikanti', category: 'restaurant', address: 'Riga', source: 'test', source_ref: 'p1' }).lead;
  const o = addOutput({ task_id: null, agent: 'arturs', kind: 'site', title: 'Site', body: JSON.stringify(bremenes, null, 2), path: '/sites/bremenes/', lead_id: lead.id, client_slug: 'bremenes', status: 'approved' });
  const done = checkAllSitePhotos();
  assert.deepEqual(done.map((d) => d.slug), ['bremenes']);
  assert.ok(done[0].fixed.includes('Hearty Burgers → burger'));
  assert.ok(isOf('burger', JSON.parse(getOutput(o.id).body).photos.signatures[0]));
  assert.ok(!readFileSync(join(SITES_DIR, 'bremenes', 'index.html'), 'utf8').includes(wrong[0]));
  assert.deepEqual(checkAllSitePhotos(), [], 'a second start changes nothing');
});
