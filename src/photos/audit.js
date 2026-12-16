// The photo check. Before any page is drawn, every labelled picture is checked against its label: each favourite
// card and each menu item must show what it is called ("Hearty Burgers" shows burgers, "Artisan Coffee" shows
// coffee). A picture that shows something else (another dish, a dining room, a kitchen) is replaced with one of the
// right dish from the library, never used twice on one page. The business's own photos (/media/...) are kept:
// they chose them. A label that names no dish we know keeps its picture.

import { rng } from '../employees/brand.js';
import { SUBJECTS, dishSubject, subjectPhotos, subjectPicker } from './dishes.js';

// Which dishes each library photo shows (built once). One photo can be filed under two (espresso and cappuccino).
let SUBJECTS_OF = null;
const shows = (src, subject) => {
  if (!SUBJECTS_OF) {
    SUBJECTS_OF = new Map();
    for (const s of SUBJECTS) for (const p of subjectPhotos(s)) SUBJECTS_OF.set(p.src, (SUBJECTS_OF.get(p.src) || new Set()).add(s));
  }
  return Boolean(SUBJECTS_OF.get(String(src || '').split('?')[0])?.has(subject));
};
const own = (src) => String(src || '').startsWith('/media/');
/** The dish a label is about: its name first, then its words, then its section. */
export const expectedSubject = (name, words = '', section = '') => dishSubject(name) || dishSubject(words) || dishSubject(section);

/**
 * Returns { spec, fixed }: a copy of the spec with every labelled picture showing what its label says, and a list of
 * what was replaced (empty when all was right). The same spec always gives the same result.
 */
export function auditPhotos(spec) {
  if (!spec?.photos) return { spec, fixed: [] };
  const used = new Set([...JSON.stringify(spec.photos).matchAll(/https:\/\/images\.unsplash\.com\/photo-[0-9a-z-]+/g)].map((m) => m[0].replace('https://images.unsplash.com/photo-', '')));
  const pick = subjectPicker([], rng(`${spec.slug || 'site'}:photo-check`), used);
  const fixed = [];
  const check = (label, src, subject) => {
    if (!subject || own(src) || shows(src, subject)) return src;
    const p = pick.take(subject);
    if (!p) return src;
    fixed.push({ label, was: src || null, now: p.src, subject });
    return p.src;
  };
  const out = { ...spec, photos: { ...spec.photos } };
  const sigs = spec.copy?.signatures || [];
  if (Array.isArray(spec.photos.signatures)) {
    out.photos.signatures = spec.photos.signatures.map((src, i) => (sigs[i] ? check(sigs[i].title, src, expectedSubject(sigs[i].title, sigs[i].text)) : src));
  }
  if (Array.isArray(spec.menu)) {
    out.menu = spec.menu.map((c) => ({ ...c, items: (c.items || []).map((it) => {
      const subject = expectedSubject(it.name, it.desc, c.category);
      // An item without a picture keeps none unless we know what it is; one we know gets its dish.
      const next = check(it.name, it.photo, subject);
      return next === it.photo ? it : { ...it, photo: next };
    }) }));
  }
  return { spec: fixed.length ? out : spec, fixed };
}
