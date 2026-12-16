// Each website's own motion style: fits the business, stays the same for a site, differs between sites.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-motion';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { MOTION, pickMotion, motionFor, describeMotion } = await import('../src/employees/motion.js');
const { renderCinematic } = await import('../src/employees/cinematic.js');
const fixture = JSON.parse(readFileSync(new URL('./fixtures/cinematic-spec.json', import.meta.url)));

test('a site always gets the same style, and sites differ from each other', () => {
  assert.deepEqual(pickMotion({ category: 'restaurant', seed: 'abele' }), pickMotion({ category: 'restaurant', seed: 'abele' }));
  const styles = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(pickMotion({ category: 'restaurant', seed: `site-${i}` }))));
  assert.ok(styles.size >= 20, `30 restaurants got ${styles.size} different styles`);
  for (const s of styles) for (const [k, v] of Object.entries(JSON.parse(s))) assert.ok(MOTION[k][v], `${k}: ${v}`);
});

test('calm businesses move calmly, lively ones quickly', () => {
  for (let i = 0; i < 10; i++) {
    const spa = pickMotion({ category: 'massage', seed: `spa-${i}` });
    assert.equal(spa.tempo, 'calm');
    assert.notEqual(spa.title, 'glitch', 'no glitch for a spa');
    assert.notEqual(spa.hover, 'magnetic');
    assert.equal(pickMotion({ category: 'fast_food', seed: `burger-${i}` }).tempo, 'lively');
  }
});

test('a new look brings a clearly different style', () => {
  for (let i = 0; i < 10; i++) {
    const old = pickMotion({ category: 'cafe', seed: `c-${i}` });
    const next = pickMotion({ category: 'cafe', seed: `c-${i}-new`, avoid: old });
    assert.ok(['reveal', 'title', 'photo'].filter((k) => next[k] !== old[k]).length >= 2, JSON.stringify([old, next]));
  }
});

test('the page carries its style; older sites without one get one that fits them', () => {
  const html = renderCinematic({ ...fixture, motion: { reveal: 'blur', title: 'letters', photo: 'iris', hover: 'glow', tempo: 'calm' } });
  assert.match(html, /<body data-reveal="blur" data-title="letters" data-photo="iris" data-hover="glow" data-tempo="calm">/);
  assert.doesNotMatch(html, /class="hero__title glitch"/, 'only the glitch style glitches');
  assert.match(renderCinematic({ ...fixture, motion: { ...fixture.motion, title: 'glitch' } }), /class="hero__title glitch"/);
  const old = { ...fixture };
  delete old.motion;
  assert.deepEqual(motionFor(old), motionFor(old));
  assert.deepEqual(motionFor({ ...old, motion: { reveal: 'nonsense' } }).reveal === 'nonsense', false, 'unknown values are replaced');
  assert.match(describeMotion(motionFor(old)), /tempo (calm|normal|lively)$/);
});

test('every style has a finished state for visitors who turned motion off', () => {
  const css = readFileSync(new URL('../templates/cinematic/css/style.css', import.meta.url), 'utf8');
  const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  for (const sel of ['body[data-reveal] .reveal-up', 'body[data-photo] .photo-reveal', 'body[data-title] .hero__title .char']) assert.ok(reduced.includes(sel), sel);
  for (const [k, list] of Object.entries({ reveal: ['blur', 'wipe', 'scale'], title: ['sweep', 'focus'], photo: ['zoom', 'slide', 'iris'], hover: ['lift', 'glow'], tempo: ['calm', 'lively'] })) {
    for (const v of list) assert.ok(css.includes(`[data-${k}="${v}"]`), `${k}=${v} is drawn`);
  }
});
