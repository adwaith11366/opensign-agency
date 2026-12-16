// Photos by subject: each dish and service gets a photo of itself, and each kind of place shows what it sells.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.DATA_DIR = './out/test-photos';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { dishSubject, businessSubjects, subjectPhotos, SUBJECTS } = await import('../src/photos/dishes.js');
const { pickPhotos, matchDishPhotos } = await import('../src/photos/library.js');

test('dish names in English, Latvian and Russian find their photos', () => {
  const cases = { Margherita: 'pizza', 'Spaghetti carbonara': 'spaghetti', 'Penne arrabbiata': 'pasta', 'Double cheeseburger': 'burger', 'Grilled salmon': 'grilled-salmon',
    'Pelmeņi ar krējumu': 'dumplings', Borščs: 'soup', 'Пицца Маргарита': 'pizza', 'Flat white': 'cappuccino', 'Cinnamon bun': 'cinnamon-roll', 'Gel polish manicure': 'manicure',
    "Men's haircut": 'haircut', Balayage: 'hair-coloring', 'Beard trim': 'barber-beard', 'Lash lift': 'eyelash-extensions', Medaļa: null };
  for (const [name, want] of Object.entries(cases)) assert.equal(dishSubject(name), want, name);
  for (const s of SUBJECTS) assert.ok(subjectPhotos(s).length >= 1, s);
});

test('a pizzeria shows pizza, a barber shows barbers, a cafe shows coffee and its room', () => {
  assert.deepEqual(businessSubjects({ category: 'restaurant', cuisine: 'pizza' }).slice(0, 2), ['pizza', 'pasta']);
  assert.ok(!businessSubjects({ category: 'restaurant', cuisine: 'pizza' }).includes('steak'));
  assert.equal(businessSubjects({ category: 'hairdresser', name: 'Barber Bros' })[0], 'barber-beard');
  assert.equal(businessSubjects({ category: 'beauty', name: 'Nail Studio' })[0], 'manicure');
  const cafe = businessSubjects({ category: 'cafe' });
  assert.ok(cafe.includes('cappuccino') && cafe.some((s) => /seating|terrace|interior/.test(s)));
  // A pizzeria's general photos are mostly pizza and pasta, not coffee.
  const p = pickPhotos({ category: 'restaurant', cuisine: 'pizza', leadId: 1, seed: 'x' });
  const all = [p.photos.story, ...p.photos.process, ...p.photos.trail, ...p.photos.social];
  const ids = new Set(['pizza', 'pasta'].flatMap((s) => subjectPhotos(s).map((x) => x.src)));
  assert.ok(all.filter((s) => ids.has(s)).length >= all.length / 2, 'mostly pizza and pasta');
});

test('signature panels and menu items get their own dish; the owner\'s photos stay', () => {
  const photos = { story: 'a', process: [], reserve: 'b', visit: 'c', social: [], signatures: ['https://images.unsplash.com/photo-old', '/media/7', 'https://images.unsplash.com/photo-old2', 'https://images.unsplash.com/photo-old3'] };
  const signatures = [{ title: 'Pasta al pomodoro', text: 'Fresh tomato.' }, { title: 'Tiramisu', text: '' }, { title: 'House burger', text: '' }, { title: 'Our story', text: 'Made by hand.' }];
  const menu = [{ category: 'Pizza', items: [{ name: 'Diavola', desc: '' }, { name: 'Funghi' }] }, { category: 'Drinks', items: [{ name: 'Red wine', photo: '/media/9' }] }];
  const out = matchDishPhotos({ photos, signatures, menu, seed: 's', category: 'restaurant', cuisine: 'italian' });
  const subjectOf = (src) => SUBJECTS.find((s) => subjectPhotos(s).some((x) => x.src === src));
  assert.equal(subjectOf(out.photos.signatures[0]), 'pasta');
  assert.equal(out.photos.signatures[1], '/media/7');
  assert.equal(subjectOf(out.photos.signatures[2]), 'burger');
  assert.ok(subjectOf(out.photos.signatures[3]), 'a dish photo of the place, even with no dish named');
  assert.equal(subjectOf(out.menu[0].items[0].photo), 'pizza'); // by its category
  assert.equal(out.menu[1].items[0].photo, '/media/9');
  assert.equal(new Set(out.photos.signatures).size, 4, 'no photo twice');
  assert.ok(out.credits.length && out.sources.every((s) => s.licence === 'Unsplash licence'));
});

test('a menu item is pictured as what it is called, not by a word in its description or section', async () => {
  const { matchDishPhotos } = await import('../src/photos/library.js');
  const { subjectPhotos } = await import('../src/photos/dishes.js');
  const of = (subject) => new Set(subjectPhotos(subject).map((p) => p.src));
  const menu = [
    { category: 'Drinks', items: [{ name: 'House red wine', desc: 'pairs well with our pasta' }, { name: 'Espresso', desc: '' }] },
    { category: 'Pasta', items: [{ name: 'Penne', desc: 'with a cappuccino-coloured cream sauce' }, { name: 'Carbonara', desc: '' }] },
    { category: 'Desserts', items: [{ name: 'House special', desc: 'ask your waiter' }] },
  ];
  const r = matchDishPhotos({ photos: { signatures: [] }, menu, seed: 1, category: 'restaurant', cuisine: 'italian', name: 'Laristita' }).menu;
  const photo = (c, i) => r[c].items[i].photo;
  assert.ok(of('red-wine').has(photo(0, 0)), 'the wine shows wine, not pasta');
  assert.ok(of('espresso').has(photo(0, 1)));
  assert.ok(of('pasta').has(photo(1, 0)), 'the penne shows pasta, not coffee');
  assert.ok(of('spaghetti').has(photo(1, 1)));
  assert.ok(of('cake-slice').has(photo(2, 0)), 'a name that says nothing falls back to its section');
});
