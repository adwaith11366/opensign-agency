// The client's "My business" dashboard in their workspace: their name and the words on their site, their
// menu and their own photos. Every save goes straight onto their pages (no AI, no rebuild): the draft while
// it is a draft, the live pages once it is online. The team sees what changed in the workspace.

import { db } from '../db/index.js';
import { getOutput, editOutput } from '../db/records.js';
import { addPhoto, matchDishPhotos, removePhoto } from '../photos/library.js';
import { SITE_TEXTS, applySiteText, getDetails, saveDetails } from '../employees/sitebuild.js';
import { getWorkspace, placeOwnPhotos, say, writePages } from './workspaces.js';

export class ContentError extends Error {}

const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const MAX_PHOTOS = 40;
// What each kind of photo is for, in the client's words.
export const PHOTO_ROLES = {
  hero: 'Opening photo (the first thing people see)',
  interior: 'Inside',
  seating: 'Tables and seating',
  exterior: 'Outside and the street',
  menu: 'A dish or service (name it, and it goes with that item on the menu)',
  logo: 'Logo',
  photo: 'Other photo',
};
const TEXT_LABELS = { eyebrow: 'Small line above the title', heroTitle: 'Big title', heroSub: 'Line under the title', heroLate: 'Closing line of the opening', heroButton: 'Opening button', storyHead: 'Your story: heading', storyLead: 'Your story: text', signaturesHead: 'Favourites: heading', menuHead: 'Menu: heading', reserveHead: 'Booking: heading', visitHead: 'Find us: heading' };

const site = (w) => {
  const o = w.site_output_id ? getOutput(w.site_output_id) : null;
  const spec = parse(o?.body, null);
  return spec?.slug ? { o, spec } : null;
};

/** Their menu with a photo of each item, chosen by the item's name (their own named dish photos go on top later). */
function picturedMenu(spec, menu) {
  const fresh = menu.map((c) => ({ ...c, items: c.items.map((i) => ({ ...i, photo: null })) }));
  try {
    return matchDishPhotos({ photos: { ...(spec.photos || {}), signatures: [] }, menu: fresh, seed: spec.slug, category: spec.business?.category, name: spec.business?.name }).menu;
  } catch { return fresh; }
}

/** Puts the saved name, words, menu and photos onto the pages that exist (draft or live). */
export function refresh(workspaceId) {
  const w = getWorkspace(workspaceId);
  const s = site(w);
  if (!s) return false;
  const d = getDetails(w.lead_id);
  let spec = applySiteText(s.spec, d.site);
  // Their menu replaces ours; ours is kept (aiMenu) for when they clear theirs.
  const aiMenu = spec.aiMenu || { menu: spec.menu, sample: Boolean(spec.menuSample) };
  spec = d.menu.length
    ? { ...spec, aiMenu, menu: picturedMenu(spec, d.menu), menuSample: false }
    : { ...spec, aiMenu, menu: picturedMenu(spec, aiMenu.menu || []), menuSample: aiMenu.sample };
  spec = placeOwnPhotos(spec, w.materials);
  spec.bookingRules = { maxGuests: d.bookings?.maxGuests || null };
  writePages(w, spec, w.status === 'Published');
  editOutput(s.o.id, { body: JSON.stringify(spec, null, 2) });
  return true;
}

/** Everything the dashboard shows. */
export function contentOf(workspaceId) {
  const w = getWorkspace(workspaceId);
  const s = site(w);
  const d = getDetails(w.lead_id);
  const ours = s?.spec.aiCopy || s?.spec.copy || {};
  const mine = d.site || {};
  return {
    hasSite: Boolean(s),
    name: mine.name || '',
    nameNow: s?.spec.business?.name || w.lead.name,
    nameOurs: s?.spec.aiName || w.lead.name,
    texts: Object.entries(TEXT_LABELS).map(([k, label]) => ({ key: k, label, max: SITE_TEXTS[k], mine: mine.copy?.[k] || '', ours: ours[k] || '' })),
    signatures: (ours.signatures || []).slice(0, 4).map((x, i) => ({ ours: { title: x.title || '', text: x.text || '', price: x.price || '' }, mine: mine.signatures?.[i] || { title: '', text: '', price: '' } })),
    menu: d.menu.length ? d.menu : (s?.spec.menu || []).map((c) => ({ category: c.category, items: (c.items || []).map((i) => ({ name: i.name, desc: i.desc || '', price: i.price ?? null, tags: i.tags || [] })) })),
    menuIsSample: !d.menu.length && Boolean(s?.spec.menuSample),
    menuLabel: s?.spec.labels?.menu || 'menu',
    photos: w.materials.filter((m) => m.role !== 'video').map((m) => ({ id: m.id, role: m.role, alt: m.alt, src: m.src })),
    roles: PHOTO_ROLES,
    maxPhotos: MAX_PHOTOS,
  };
}

/** The client's name and words. Empty boxes go back to what we wrote. */
export function saveTexts(workspaceId, body = {}) {
  const w = getWorkspace(workspaceId);
  const before = getDetails(w.lead_id).site || {};
  const next = saveDetails(w.lead_id, { ...getDetails(w.lead_id), site: { name: body.name, copy: body.copy, signatures: body.signatures } }).site;
  if (JSON.stringify(before) === JSON.stringify(next)) return contentOf(workspaceId);
  const shown = refresh(workspaceId);
  say(workspaceId, 'Client', `Changed the name and words on their site${next.name && next.name !== before.name ? ` (name: ${next.name})` : ''}.${shown ? ' Their pages show it now.' : ''}`, 'client');
  return contentOf(workspaceId);
}

/** The client's menu or price list, as it should appear on the site. */
export function saveMenu(workspaceId, menu) {
  if (!Array.isArray(menu)) throw new ContentError('The menu was not sent.');
  const w = getWorkspace(workspaceId);
  let d;
  try { d = saveDetails(w.lead_id, { ...getDetails(w.lead_id), menu }); } catch (e) { throw new ContentError(e.message); }
  const n = d.menu.reduce((a, c) => a + c.items.length, 0);
  const shown = refresh(workspaceId);
  say(workspaceId, 'Client', n ? `Updated their menu: ${d.menu.length} ${d.menu.length === 1 ? 'section' : 'sections'}, ${n} items.${shown ? ' Their pages show it now.' : ''}` : 'Cleared their menu: the site shows the menu we made again.', 'client');
  return contentOf(workspaceId);
}

/** A photo of their own, uploaded from their phone or computer (already made smaller in the browser). */
export function addClientPhoto(workspaceId, { dataUrl, role = 'photo', alt = '' } = {}) {
  const w = getWorkspace(workspaceId);
  if (db.prepare("SELECT COUNT(*) n FROM media WHERE kind = 'photo' AND lead_id = ?").get(w.lead_id).n >= MAX_PHOTOS) throw new ContentError(`You have ${MAX_PHOTOS} photos already: remove one first.`);
  if (!PHOTO_ROLES[role]) role = 'photo';
  if (role === 'menu' && !String(alt).trim()) throw new ContentError('Write the name of the dish or service, so the photo goes with it.');
  try {
    addPhoto({ leadId: w.lead_id, role, dataUrl, alt: String(alt).trim() || PHOTO_ROLES[role], source: 'Uploaded by the owner in their workspace', licence: "The owner's own photo" });
  } catch (e) { throw new ContentError(e.message); }
  const shown = refresh(workspaceId);
  say(workspaceId, 'Client', `Added a photo (${PHOTO_ROLES[role].split(' (')[0].toLowerCase()}${alt ? `: ${String(alt).slice(0, 60)}` : ''}).${shown ? ' Their pages show it now.' : ''}`, 'client');
  return contentOf(workspaceId);
}

/** Only their own photos can be removed. */
export function removeClientPhoto(workspaceId, photoId) {
  const w = getWorkspace(workspaceId);
  const m = db.prepare("SELECT id, alt FROM media WHERE id = ? AND kind = 'photo' AND lead_id = ?").get(Number(photoId), w.lead_id);
  if (!m) throw new ContentError('That photo is not one of yours.');
  removePhoto(m.id);
  const shown = refresh(workspaceId);
  say(workspaceId, 'Client', `Removed a photo${m.alt ? ` (${m.alt.slice(0, 60)})` : ''}.${shown ? ' Their pages show it now.' : ''}`, 'client');
  return contentOf(workspaceId);
}

/** When the client asks Arturs to rewrite the words, their own typed texts give way (the name stays). */
export function clearOwnWords(leadId) {
  const d = getDetails(leadId);
  if (!d.site?.copy && !d.site?.signatures) return;
  saveDetails(leadId, { ...d, site: { name: d.site.name } });
}
