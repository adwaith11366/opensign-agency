// The photo library: free Unsplash photos per kind of business (src/photos/unsplash.json, with each
// photographer's name), plus the photos the Boss adds in the dashboard. Every site picks its own set,
// preferring the business's own photos, then photos the Boss added for that kind, then the library.

import { readFileSync } from 'node:fs';
import { db, nowIso } from '../db/index.js';
import { rng } from '../employees/brand.js';

const RAW = JSON.parse(readFileSync(new URL('./unsplash.json', import.meta.url), 'utf8'));

// Opening shots chosen by eye: index in the group's candidates, where the camera zooms (f) and where
// the particles start (s), as fractions of the photo's width and height. shot2 = the second shot.
const HEROES = {
  coffee: { shot1: [[1, [0.48, 0.55], [0.48, 0.45]], [3, [0.56, 0.62], [0.55, 0.52]], [8, [0.55, 0.62], [0.55, 0.52]]], shot2: [0, 7, 6] },
  bakery: { shot1: [[2, [0.5, 0.55], [0.5, 0.45]], [7, [0.5, 0.68], [0.5, 0.58]], [1, [0.5, 0.55], [0.45, 0.45]]], shot2: [6, 0, 3] },
  restaurant: { shot1: [[13, [0.55, 0.62], [0.55, 0.45]], [17, [0.5, 0.65], [0.5, 0.52]], [12, [0.45, 0.45], [0.45, 0.3]], [16, [0.45, 0.55], [0.45, 0.45]]], shot2: [2, 14, 3] },
  fastfood: { shot1: [[1, [0.5, 0.65], [0.5, 0.45]], [2, [0.5, 0.7], [0.5, 0.42]], [9, [0.55, 0.65], [0.7, 0.4]], [17, [0.5, 0.6], [0.5, 0.5]]], shot2: [7, 8, 15] },
  bar: { shot1: [[8, [0.5, 0.6], [0.5, 0.5]], [0, [0.3, 0.55], [0.3, 0.45]], [3, [0.55, 0.6], [0.55, 0.5]], [9, [0.5, 0.45], [0.5, 0.4]]], shot2: [7, 1, 6] },
  dessert: { shot1: [[2, [0.5, 0.55], [0.5, 0.42]], [3, [0.55, 0.5], [0.55, 0.38]], [4, [0.7, 0.4], [0.7, 0.32]]], shot2: [1, 0, 6] },
  beauty: { shot1: [[1, [0.5, 0.55], [0.5, 0.4]], [2, [0.5, 0.4], [0.5, 0.3]]], shot2: [4, 3, 0] },
  florist: { shot1: [[3, [0.55, 0.55], [0.55, 0.45]], [6, [0.45, 0.55], [0.45, 0.45]], [9, [0.55, 0.55], [0.55, 0.45]], [1, [0.5, 0.5], [0.5, 0.4]]], shot2: [5, 2, 7] },
  fitness: { shot1: [[0, [0.45, 0.6], [0.45, 0.5]], [4, [0.55, 0.5], [0.55, 0.4]], [6, [0.5, 0.55], [0.5, 0.45]]], shot2: [1, 2, 3] },
  health: { shot1: [[8, [0.5, 0.55], [0.5, 0.45]], [3, [0.5, 0.55], [0.5, 0.45]]], shot2: [0, 9, 4] },
  repair: { shot1: [[3, [0.5, 0.6], [0.5, 0.5]], [8, [0.55, 0.6], [0.55, 0.5]], [7, [0.5, 0.6], [0.5, 0.5]], [13, [0.5, 0.5], [0.5, 0.4]]], shot2: [2, 4, 9, 11] },
  shop: { shot1: [[7, [0.5, 0.6], [0.5, 0.5]], [9, [0.5, 0.5], [0.5, 0.4]], [2, [0.5, 0.5], [0.5, 0.4]]], shot2: [0, 1, 4] },
  pet: { shot1: [[2, [0.5, 0.5], [0.5, 0.4]], [3, [0.55, 0.45], [0.55, 0.35]], [1, [0.45, 0.45], [0.45, 0.35]]], shot2: [5, 9, 6] },
  hotel: { shot1: [[7, [0.5, 0.55], [0.5, 0.45]], [1, [0.5, 0.6], [0.5, 0.5]], [0, [0.5, 0.55], [0.5, 0.45]]], shot2: [5, 6, 2] },
  tattoo: { shot1: [[1, [0.45, 0.5], [0.45, 0.4]], [7, [0.5, 0.5], [0.5, 0.4]], [4, [0.5, 0.5], [0.5, 0.4]]], shot2: [5, 8, 0] },
};

export const GROUP_OF = {
  cafe: 'coffee', bakery: 'bakery', pastry: 'dessert', restaurant: 'restaurant', fast_food: 'fastfood', bar: 'bar', pub: 'bar',
  hairdresser: 'beauty', beauty: 'beauty', massage: 'beauty', florist: 'florist', fitness: 'fitness', dentist: 'health', optician: 'health',
  veterinary: 'pet', car_repair: 'repair', bicycle: 'repair', clothes: 'shop', gift: 'shop', shoes: 'shop', jewelry: 'shop', furniture: 'shop',
  tailor: 'shop', pet: 'pet', guest_house: 'hotel', tattoo: 'tattoo',
};
export const GROUPS = Object.keys(RAW);

const unsplash = (id) => `https://images.unsplash.com/photo-${id}`;
const entry = (s) => { const [id, by, q] = s.split('|'); return { src: unsplash(id), id, by, subject: q.replace(/-/g, ' '), source: `https://unsplash.com/photos/${id}`, licence: 'Unsplash licence' }; };

/** Every library photo of a group, for the Photos page. */
export function libraryGroup(group) {
  const g = RAW[group];
  if (!g) return null;
  const hidden = new Set(db.prepare("SELECT ref FROM media WHERE kind = 'hidden'").all().map((r) => r.ref));
  const heroIdx = new Set((HEROES[group]?.shot1 || []).map((x) => x[0]));
  return {
    heroes: g.h.map((s, i) => ({ ...entry(s), opening: heroIdx.has(i) })).filter((p) => !hidden.has(p.id)),
    photos: g.p.map(entry).filter((p) => !hidden.has(p.id)),
  };
}

/** Photos the Boss added: for one business, or for a kind of business. */
export function addedPhotos({ leadId = null, group = null } = {}) {
  const rows = leadId
    ? db.prepare("SELECT id, role, alt, source, licence, focus, lead_id, group_key, url, created_at FROM media WHERE kind = 'photo' AND lead_id = ? ORDER BY id").all(leadId)
    : db.prepare("SELECT id, role, alt, source, licence, focus, lead_id, group_key, url, created_at FROM media WHERE kind = 'photo' AND lead_id IS NULL AND group_key = ? ORDER BY id").all(group);
  return rows.map((r) => ({ ...r, src: r.url || `/media/${r.id}`, by: r.source, focus: r.focus ? JSON.parse(r.focus) : null }));
}

const usage = () => {
  const n = new Map();
  for (const r of db.prepare("SELECT body FROM outputs WHERE kind = 'site' AND status != 'rejected' AND body LIKE '%\"photos\"%' ORDER BY id DESC LIMIT 200").all()) {
    for (const m of r.body.matchAll(/photo-([0-9a-z-]+)/g)) n.set(m[1], (n.get(m[1]) || 0) + 1);
  }
  return n;
};

/**
 * One full set of photos for a site: hero shots, story, 4 process cards, 4 signature panels, reservation,
 * 6 social tiles, visit background, 8 trail images. Least-used library photos first, so sites differ.
 */
export function pickPhotos({ category, leadId, seed }) {
  const group = GROUP_OF[category] || 'shop';
  const r = rng(`${seed}:photos`);
  const used = usage();
  const hidden = new Set(db.prepare("SELECT ref FROM media WHERE kind = 'hidden'").all().map((x) => x.ref));
  const shuffle = (list) => list.map((x) => [x, r() + (used.get(x.id) || 0)]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  const own = addedPhotos({ leadId });
  const groupAdded = addedPhotos({ group });
  const lib = shuffle(RAW[group].p.map(entry).filter((p) => !hidden.has(p.id)));
  const heroCands = RAW[group].h.map(entry);
  const pool = [...own, ...groupAdded, ...lib];
  let k = 0;
  const next = () => pool[k++ % pool.length];

  // Opening shot: the business's own chosen hero first, then the Boss's, then a chosen library one.
  const ownHero = [...own, ...groupAdded].find((p) => p.role === 'hero');
  const h = HEROES[group];
  const pickH = shuffle(h.shot1.map(([i, f, s]) => ({ ...heroCands[i], f, s })).filter((x) => x.id && !hidden.has(x.id)))[0];
  const shot1 = ownHero ? { src: ownHero.src, focus: ownHero.focus || [0.5, 0.5], steam: ownHero.focus ? [ownHero.focus[0], ownHero.focus[1] - 0.1] : [0.5, 0.42], by: ownHero.by, source: ownHero.source, licence: ownHero.licence } : { src: pickH.src, focus: pickH.f, steam: pickH.s, by: pickH.by, id: pickH.id, source: pickH.source, licence: pickH.licence };
  const two = shuffle(h.shot2.map((i) => heroCands[i]).filter((x) => x && !hidden.has(x.id)))[0];
  const shot2 = two ? { src: two.src, focus: [0.5, 0.5], by: two.by, id: two.id, source: two.source, licence: two.licence } : null;

  const set = {
    hero: { shot1, shot2 },
    story: next(), process: [next(), next(), next(), next()], signatures: [next(), next(), next(), next()],
    reserve: next(), social: [next(), next(), next(), next(), next(), next()], visit: next(),
    trail: Array.from({ length: 8 }, () => next()),
  };
  const all = [shot1, shot2, set.story, ...set.process, ...set.signatures, set.reserve, ...set.social, set.visit, ...set.trail].filter(Boolean);
  const credits = [...new Map(all.filter((p) => p.by).map((p) => [p.by, { by: p.by, source: p.source || p.src }])).values()];
  const src = (p) => p?.src;
  return {
    photos: { hero: set.hero, story: src(set.story), process: set.process.map(src), signatures: set.signatures.map(src), reserve: src(set.reserve), social: set.social.map(src), visit: src(set.visit), trail: set.trail.map(src) },
    credits,
    // Every photo with where it came from, for the record the master prompt asks for.
    sources: all.map((p) => ({ src: p.src, by: p.by || null, source: p.source || null, licence: p.licence || 'given by the Boss' })),
    own: own.length > 0,
  };
}

/** The Boss adds a photo: an uploaded image (data URL, already resized in the browser) or a web address. */
export function addPhoto({ leadId = null, group = null, role = 'photo', dataUrl = null, url = null, alt = '', source = '', licence = '', focus = null }) {
  let mime = null;
  let data = null;
  if (dataUrl) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) throw new Error('Only JPEG, PNG or WebP images.');
    if (m[2].length > 2_800_000) throw new Error('The image is too large (about 2 MB at most).');
    [, mime, data] = m;
  } else if (!/^https:\/\/\S+$/i.test(url || '')) throw new Error('Give an image file or an https web address.');
  if (!String(source).trim()) throw new Error('Say where the photo comes from (for example: from the owner, or the web address of its page).');
  const res = db.prepare('INSERT INTO media(kind, role, lead_id, group_key, mime, data, url, alt, source, licence, focus, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run('photo', role === 'hero' ? 'hero' : 'photo', leadId, leadId ? null : group, mime, data, dataUrl ? null : url, String(alt).slice(0, 200), String(source).slice(0, 300), String(licence || 'permission from the owner').slice(0, 200), focus ? JSON.stringify(focus) : null, nowIso());
  return Number(res.lastInsertRowid);
}

export const removePhoto = (id) => db.prepare("DELETE FROM media WHERE id = ? AND kind = 'photo'").run(id).changes;
export const hideLibraryPhoto = (id, hide = true) => (hide ? db.prepare("INSERT INTO media(kind, ref, created_at) VALUES('hidden', ?, ?)").run(id, nowIso()) : db.prepare("DELETE FROM media WHERE kind = 'hidden' AND ref = ?").run(id)).changes;
export const mediaFile = (id) => db.prepare("SELECT mime, data, url FROM media WHERE id = ? AND kind = 'photo'").get(id) ?? null;
