// Each website's own motion style: how sections appear, how the opening title moves, how photos come in, how
// buttons answer the cursor, and the tempo. Picked once per site to fit the business (calm for a spa or a salon,
// lively for a burger bar or a pub) and kept on the site's record, so the site keeps its character. The styles
// are drawn by templates/cinematic/css/style.css and js/main.js; all of them switch off for reduced motion.

import { rng } from './brand.js';

export const MOTION = {
  reveal: { rise: 'Words and blocks rise into place', blur: 'Blocks come into focus', wipe: 'Blocks wipe in from the side', scale: 'Blocks grow into place' },
  title: { letters: 'Title letters rise in one by one', glitch: 'Title letters rise in, with a light glitch', sweep: 'A soft light passes over the title letters', focus: 'The title letters come into focus' },
  photo: { wipe: 'Photos wipe up', zoom: 'Photos zoom softly in', slide: 'Photos slide in from the side', iris: 'Photos open from the centre' },
  hover: { magnetic: 'Buttons follow the cursor', lift: 'Buttons lift', glow: 'Buttons glow' },
  tempo: { calm: 'Calm', normal: 'Normal', lively: 'Lively' },
};

const CALM = ['beauty', 'massage', 'spa', 'hairdresser', 'cosmetics', 'pastry'];
const LIVELY = ['fast_food', 'bar', 'pub', 'ice_cream', 'nightclub', 'biergarten'];

/** The choices that suit a kind of business. */
function pools(category) {
  if (CALM.includes(category)) return { reveal: ['blur', 'scale', 'rise'], title: ['sweep', 'focus', 'letters'], photo: ['zoom', 'iris', 'wipe'], hover: ['lift', 'glow'], tempo: ['calm'] };
  if (LIVELY.includes(category)) return { reveal: ['rise', 'wipe', 'scale'], title: ['glitch', 'letters', 'sweep'], photo: ['slide', 'wipe', 'zoom'], hover: ['magnetic', 'lift'], tempo: ['lively'] };
  return { reveal: Object.keys(MOTION.reveal), title: Object.keys(MOTION.title), photo: Object.keys(MOTION.photo), hover: Object.keys(MOTION.hover), tempo: ['normal', 'normal', 'calm', 'lively'] };
}

/** A motion style for a site: the same seed always gives the same style; avoid: a style to differ from. */
export function pickMotion({ category = '', seed = 'site', avoid = null } = {}) {
  const p = pools(category);
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = rng(`${seed}:motion:${attempt}`);
    const m = Object.fromEntries(Object.entries(p).map(([k, list]) => [k, list[Math.floor(r() * list.length)]]));
    // A new style must differ visibly from the one it replaces.
    if (!avoid || ['reveal', 'title', 'photo'].filter((k) => m[k] !== avoid[k]).length >= 2) return m;
  }
  return Object.fromEntries(Object.entries(p).map(([k, list]) => [k, list.find((x) => x !== avoid?.[k]) || list[0]]));
}

/** The site's style: its own if it has one (each part checked), otherwise one picked for it. */
export function motionFor(spec) {
  const picked = pickMotion({ category: spec?.business?.category, seed: spec?.slug || spec?.business?.name });
  const m = spec?.motion || {};
  return Object.fromEntries(Object.keys(MOTION).map((k) => [k, MOTION[k][m[k]] ? m[k] : picked[k]]));
}

/** In words, for the client and the Boss ("Blocks come into focus, a slow light sweeps across the title, ..."). */
export const describeMotion = (m) => [MOTION.reveal[m.reveal], MOTION.title[m.title], MOTION.photo[m.photo], MOTION.hover[m.hover]].join('; ') + `; tempo ${MOTION.tempo[m.tempo].toLowerCase()}`;
