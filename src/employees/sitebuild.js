// Arturs builds a cinematic website for one business (master prompt, phases 2 to 4):
// real facts from OpenStreetMap and from the details the Boss added, the look Liva chose,
// photos from the library (or the business's own), and wording the AI writes without inventing anything.

import { join } from 'node:path';
import { arr, generateJson, obj, str } from '../ai/index.js';
import { db, nowIso } from '../db/index.js';
import { getLead, updateLead } from '../db/records.js';
import { matchDishPhotos, pickPhotos, pickVideo } from '../photos/library.js';
import { makeBrand } from './brand.js';
import { makeLayout, profileFor, renderCinematic, templateHours } from './cinematic.js';
import { pickMotion } from './motion.js';
import { rng } from './brand.js';
import { readPage } from './sitecheck.js';
import { SITES_DIR, outreachLanguage, writeFile } from './common.js';
import { freshTags, parseHours, usefulTags } from './facts.js';
import { withoutKit } from './kit.js';

const BLANK = { menu: [], reviews: [], story: [], facts: {}, takesBookings: null, orderUrl: '', notes: '', contact: {}, site: {}, bookings: {} };

// The contact details a client (or the Boss) gives for their site. They win over what the map says.
// Kept apart from the address the agency writes to, so a client can show a different email on the site.
const DAY_KEYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
export function cleanContact(c = {}) {
  const out = {};
  const s = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const email = s(c.email, 120);
  if (email) { if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email)) throw new Error('That email address does not look right.'); out.email = email; }
  const phone = s(c.phone, 30);
  if (phone) { if (!/^\+?[\d\s()./-]{6,}$/.test(phone) || phone.replace(/\D/g, '').length < 6) throw new Error('Write the phone number with digits only, for example +371 2000 0000.'); out.phone = phone; }
  const address = s(c.address, 160);
  if (address) out.address = address;
  for (const k of ['website', 'instagram', 'facebook', 'tiktok']) {
    const v = s(c[k], 300);
    if (!v) continue;
    if (/^https?:\/\//i.test(v) ? !/^https:\/\/[^\s"'<>]+$/i.test(v) : !/^@?[A-Za-z0-9_.-]{2,60}$/.test(v)) throw new Error(`The ${k} link should start with https:// (or be just the account name).`);
    if (k === 'website' && !/^https:\/\//i.test(v)) throw new Error('The website should start with https://');
    out[k] = v;
  }
  const wa = s(c.whatsapp, 30);
  if (wa) { if (wa.replace(/\D/g, '').length < 6) throw new Error('Write the WhatsApp number with digits, for example +371 2000 0000.'); out.whatsapp = wa; }
  // Opening hours, day by day: { Mo: ['08:00', '18:00'] } or { Mo: null } for closed.
  if (c.hours && typeof c.hours === 'object') {
    const rules = [];
    for (const d of DAY_KEYS) {
      const h = c.hours[d];
      if (h === undefined) continue;
      if (!h) { rules.push(`${d} off`); continue; }
      const [a, b] = h.map((t) => s(t, 5));
      if (!/^([01]\d|2[0-4]):[0-5]\d$/.test(a || '') || !/^([01]\d|2[0-4]):[0-5]\d$/.test(b || '')) throw new Error(`Opening hours for ${d}: use times like 08:00 and 18:00.`);
      if (b <= a) throw new Error(`Opening hours for ${d}: closing time must be after opening time.`);
      rules.push(`${d} ${a}-${b}`);
    }
    if (rules.length) out.hours = rules.join('; ');
  } else if (typeof c.hours === 'string' && c.hours.trim()) {
    if (!parseHours(c.hours)) throw new Error('Opening hours could not be read.');
    out.hours = s(c.hours, 200);
  }
  // Details the client took off their site: none of them is shown, not even what the map says.
  const hidden = [...new Set((Array.isArray(c.hidden) ? c.hidden : []).filter((k) => CONTACT_KEYS.includes(k)))];
  if (hidden.length) out.hidden = hidden;
  return out;
}
export const CONTACT_KEYS = ['phone', 'email', 'address', 'website', 'instagram', 'facebook', 'tiktok', 'whatsapp', 'hours'];

/** The restaurant's booking settings, checked. Missing ones take the defaults in bookings.js. */
export function cleanBookingSettings(b = {}) {
  const out = {};
  const num = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined; };
  if (b.enabled !== undefined) out.enabled = Boolean(b.enabled);
  if (b.autoConfirm !== undefined) out.autoConfirm = Boolean(b.autoConfirm);
  const email = String(b.notifyEmail ?? '').trim().toLowerCase().slice(0, 120);
  if (email) { if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email)) throw new Error('The email for booking requests does not look right.'); out.notifyEmail = email; }
  for (const [k, lo, hi] of [['maxPerSlot', 0, 200], ['maxGuests', 1, 100], ['minNoticeHours', 0, 72], ['keepDays', 30, 730]]) {
    if (b[k] === undefined || b[k] === '') continue;
    const n = num(b[k], lo, hi);
    if (n === undefined) throw new Error(`Booking setting ${k}: use a whole number from ${lo} to ${hi}.`);
    out[k] = n;
  }
  return out;
}

// Texts on the site the business may write itself, and how long each may be.
export const SITE_TEXTS = { eyebrow: 80, heroTitle: 40, heroSub: 160, heroLate: 80, heroButton: 30, storyHead: 140, storyLead: 400, signaturesHead: 80, menuHead: 60, reserveHead: 80, visitHead: 60 };
export function cleanSiteText(t = {}) {
  const one = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const out = {};
  const name = one(t.name, 60);
  if (name) out.name = name;
  const copy = Object.fromEntries(Object.entries(SITE_TEXTS).map(([k, n]) => [k, one(t.copy?.[k], n)]).filter(([, v]) => v));
  if (Object.keys(copy).length) out.copy = copy;
  const sig = (Array.isArray(t.signatures) ? t.signatures : []).slice(0, 4).map((x) => ({ title: one(x?.title, 50), text: one(x?.text, 200), price: one(x?.price, 20) }));
  if (sig.some((x) => x.title || x.text || x.price)) out.signatures = sig;
  return out;
}

/**
 * Puts the business's own name and words into a site's spec. What they left empty shows what we wrote:
 * the spec keeps our words (aiCopy) and the name we found (aiName) beside theirs.
 */
export function applySiteText(spec, site = {}) {
  const base = spec.aiCopy || spec.copy || {};
  const aiName = spec.aiName || spec.business?.name || '';
  const t = site || {};
  const copy = { ...base, ...(t.copy || {}) };
  copy.signatures = (base.signatures || []).map((s, i) => ({ ...s, ...Object.fromEntries(Object.entries(t.signatures?.[i] || {}).filter(([, v]) => v)) }));
  const name = t.name || aiName;
  const b = { ...spec.business, name, shortName: name.length > 22 ? name.split(/\s+/).slice(0, 2).join(' ') : name };
  return { ...spec, aiCopy: base, aiName, business: b, copy };
}

/** The contact details as we found them (the map listing), in place of any the client gave. */
export function originalContact(spec, lead) {
  const b = { ...spec.business };
  delete b.noAddress;
  delete b.website;
  Object.assign(b, {
    address: lead.address, phone: String(lead.phone || '').split(/[;,]/)[0].trim(), email: String(lead.email || '').split(/[;,\s]/)[0].trim(),
    hours: templateHours(parseHours(lead.hours)), hoursText: lead.hours || null, mapsUrl: MAPS(lead), socials: socials(lead),
    handle: lead.instagram ? `@${String(lead.instagram).replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/[@/]/g, '')}` : '',
  });
  return { ...spec, business: b };
}

/** Puts the client's own contact details into a site's spec (phone, email, address, hours, links). */
export function applyContact(spec, lead, contact = {}) {
  if (!contact || !Object.keys(contact).length) return spec;
  const off = new Set(contact.hidden || []);
  const c = Object.fromEntries(Object.entries(contact).filter(([k]) => !off.has(k)));
  const who = { ...lead, ...Object.fromEntries(['address', 'phone', 'email', 'instagram', 'facebook'].filter((k) => c[k]).map((k) => [k, c[k]])) };
  for (const k of ['instagram', 'facebook', 'address']) if (off.has(k)) who[k] = '';
  const b = { ...spec.business };
  if (c.phone) b.phone = c.phone;
  if (c.email) b.email = c.email;
  if (c.address) { b.address = c.address; b.mapsUrl = MAPS(who); }
  if (c.hours) { b.hours = templateHours(parseHours(c.hours)); b.hoursText = c.hours; }
  if (c.instagram) b.handle = `@${String(c.instagram).replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/[@/]/g, '')}`;
  // Taken off by the client: gone from the page, the buttons and the chatbot's facts.
  if (off.has('phone')) b.phone = '';
  if (off.has('email')) b.email = '';
  if (off.has('address')) { b.address = ''; b.noAddress = true; b.mapsUrl = MAPS(who); } else delete b.noAddress;
  if (off.has('hours')) { b.hours = null; b.hoursText = ''; }
  if (off.has('instagram')) b.handle = '';
  if (off.has('website')) b.website = '';
  const links = socials(who);
  if (c.tiktok) links.splice(-1, 0, { id: 'tiktok', label: 'TikTok', url: /^https:/.test(c.tiktok) ? c.tiktok : `https://www.tiktok.com/@${c.tiktok.replace(/^@/, '')}` });
  if (c.whatsapp) links.splice(-1, 0, { id: 'whatsapp', label: 'WhatsApp', url: `https://wa.me/${c.whatsapp.replace(/\D/g, '')}` });
  b.socials = links;
  if (c.website) b.website = c.website;
  return { ...spec, business: b };
}

/** What the Boss added about a business (menu, real reviews, facts, photos are separate). */
export function getDetails(leadId) {
  const row = db.prepare('SELECT data FROM business_details WHERE lead_id = ?').get(leadId);
  try { return { ...BLANK, ...(row ? JSON.parse(row.data) : {}) }; } catch { return { ...BLANK }; }
}

const line = (v, n = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export function saveDetails(leadId, d = {}) {
  const clean = {
    menu: (Array.isArray(d.menu) ? d.menu : []).slice(0, 12).map((c) => ({ category: line(c.category, 60), items: (Array.isArray(c.items) ? c.items : []).slice(0, 40).map((i) => ({ name: line(i.name, 80), desc: line(i.desc, 200), price: i.price === '' || i.price == null || Number.isNaN(Number(i.price)) ? null : Number(i.price), tags: (Array.isArray(i.tags) ? i.tags : String(i.tags || '').split(',')).map((t) => line(t, 20)).filter(Boolean) })).filter((i) => i.name) })).filter((c) => c.category && c.items.length),
    reviews: (Array.isArray(d.reviews) ? d.reviews : []).slice(0, 6).map((r) => ({ quote: String(r.quote || '').trim().slice(0, 600), author: line(r.author, 40), platform: line(r.platform || 'Google', 30), rating: Math.max(1, Math.min(5, Number(r.rating) || 5)), url: /^https:\/\//.test(r.url || '') ? line(r.url, 400) : '' })).filter((r) => r.quote && r.author),
    story: (Array.isArray(d.story) ? d.story : []).slice(0, 8).map((s) => ({ fact: line(s.fact, 300), source: line(s.source, 300) })).filter((s) => s.fact),
    facts: Object.fromEntries(['parking', 'wifi', 'dogs', 'access', 'vegan', 'retail'].map((k) => [k, line(d.facts?.[k], 300)]).filter(([, v]) => v)),
    takesBookings: d.takesBookings === true || d.takesBookings === false ? d.takesBookings : null,
    orderUrl: /^https:\/\//.test(d.orderUrl || '') ? line(d.orderUrl, 400) : '',
    notes: String(d.notes || '').slice(0, 2000),
    // Contact details stay as they are unless new ones are given.
    contact: d.contact === undefined ? getDetails(leadId).contact || {} : cleanContact(d.contact),
    // The name and words the business typed for its own site.
    site: d.site === undefined ? getDetails(leadId).site || {} : cleanSiteText(d.site),
    // How the restaurant takes bookings online.
    bookings: d.bookings === undefined ? getDetails(leadId).bookings || {} : cleanBookingSettings(d.bookings),
  };
  for (const r of clean.reviews) if (!/^\S+( \S\.)?$/.test(r.author)) throw new Error(`Write reviewer names as first name and initial, like "Maya R." (not "${r.author}").`);
  db.prepare('INSERT INTO business_details(lead_id, data, updated_at) VALUES(?,?,?) ON CONFLICT(lead_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(leadId, JSON.stringify(clean), nowIso());
  return clean;
}

/** Facts the chatbot may give, from OpenStreetMap tags and the Boss's details (never guessed). */
export function chatFacts(tags = {}, details = {}) {
  const f = { ...(details.facts || {}) };
  if (!f.wifi && tags.internet_access) f.wifi = /^(wlan|yes|wifi)$/.test(tags.internet_access) ? `There is wifi${tags['internet_access:fee'] === 'no' ? ', free of charge' : ''}.` : tags.internet_access === 'no' ? 'There is no wifi.' : '';
  if (!f.access && tags.wheelchair) f.access = { yes: 'The entrance is wheelchair accessible.', limited: 'Wheelchair access is limited.', no: 'The entrance is not wheelchair accessible.' }[tags.wheelchair] || '';
  if (!f.dogs && tags.dog) f.dogs = { yes: 'Dogs are welcome.', no: 'Dogs are not allowed inside.', leashed: 'Dogs on a lead are welcome.' }[tags.dog] || '';
  if (!f.vegan && (tags['diet:vegan'] === 'yes' || tags['diet:vegetarian'] === 'yes')) f.vegan = tags['diet:vegan'] === 'yes' ? 'There are vegan options.' : 'There are vegetarian options.';
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v));
}

const MAPS = (l) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.name} ${l.address || 'Riga'}`)}`;
function socials(l) {
  const out = [];
  const ig = l.instagram && (/^https?:/.test(l.instagram) ? l.instagram : `https://www.instagram.com/${String(l.instagram).replace(/^@/, '')}`);
  const fb = l.facebook && (/^https?:/.test(l.facebook) ? l.facebook : `https://www.facebook.com/${l.facebook}`);
  if (ig) out.push({ id: 'instagram', label: 'Instagram', url: ig });
  if (fb) out.push({ id: 'facebook', label: 'Facebook', url: fb });
  out.push({ id: 'maps', label: 'Google Maps', url: MAPS(l) });
  return out;
}

/** The look Liva chose for this lead, or a fresh one. */
export function brandFor(lead, seed = lead.id) {
  try {
    const b = JSON.parse(db.prepare("SELECT body FROM outputs WHERE lead_id = ? AND kind = 'look' ORDER BY id DESC LIMIT 1").get(lead.id)?.body || '{}');
    if (b.brand?.colors) return b.brand;
  } catch { /* none */ }
  return makeBrand({ category: lead.category, seed });
}

const BAD = /\[[^\]]*\]|\bplaceholder\b|lorem|since \d{4}|est\.? \d{4}|\d+ years|award|best in|#1|number one|famous|world[- ]class/i;

/** The words of the site, written by the AI. Facts only from what is given; examples clearly generic. */
/** Lines recent sites used, so each new site sounds like itself. */
function recentLines() {
  const out = [];
  for (const r of db.prepare("SELECT body FROM outputs WHERE kind = 'site' AND body LIKE '%\"template\": \"cinematic\"%' ORDER BY id DESC LIMIT 10").all()) {
    try { const c = JSON.parse(r.body).copy; out.push(c.heroSub, c.heroLate, c.storyHead, c.signaturesHead, c.reserveHead); } catch { /* skip */ }
  }
  return [...new Set(out.filter(Boolean))].slice(0, 30);
}

// The free model now and then stops half-way or returns broken JSON: one more try fixes nearly all of those.
async function writeCopy(lead, ctx) {
  try { return await writeCopyOnce(lead, ctx); } catch (e) {
    if (!/incomplete|json_validate|max completion|truncated|Failed to generate|does not match|ran out of room/i.test(e.message)) throw e;
    // A long menu on its own website is the usual reason it runs out of room: the second try copies less of it.
    return writeCopyOnce(lead, { ...ctx, shortMenu: true });
  }
}

async function writeCopyOnce(lead, ctx) {
  const prof = profileFor(lead.category);
  const avoid = recentLines();
  const kind = String(lead.category || 'business').replace(/_/g, ' ');
  const out = await withoutKit(() => generateJson({
    system: `You are Arturs, senior web writer at OpenSign AI, writing the words of a cinematic website for a real local business.
Rules: use only the facts given. Never invent history, founding years, owners, staff, awards, reviews, numbers, prices, ingredients, origins or claims ("best", "famous", "since 2010"). Where a fact is unknown, write something true of any good ${kind} (what a visit is like, what people come for) without pretending to know specifics. Specific beats vague, but never at the cost of truth.
Give this business its own voice: base the lines on its name, street, kind and services, not on stock phrases like "a place to pause", "every cup tells a story" or "our signature offerings". Keep the hero title to 2-4 words. Marquee lines are 1-3 words each. Process = four steps of a visit or of how the work is done, true for any ${kind}. Signatures = four specific dishes, drinks or services, each named plainly ("Margherita pizza", "Beef pho", "Cinnamon bun", "Balayage colour"; never "Seasonal specials", "Mains" or "Friendly service"): from its own website or the cuisine on its listing when given, otherwise typical of a ${kind}. Each photo on the page is chosen by the dish named, so name a real dish. No square brackets, no placeholders, no emoji, no travel-guide words (nestled, hidden gem, vibrant, cozy haven). Language of every text: ${outreachLanguage()}.`,
    prompt: `Business: ${lead.name}\nKind: ${kind}\nAddress: ${lead.address || 'Riga'}\nFrom its public map listing: ${JSON.stringify(ctx.tags)}\n${ctx.details.story.length ? `Verified facts from the owner or its pages: ${ctx.details.story.map((s) => s.fact).join(' | ')}\n` : ''}${ctx.own ? `Text of its own public website (${ctx.own.url}); facts written there are true, use them:\n"""${ctx.own.text.slice(0, 4000)}"""\n` : ''}${ctx.details.notes ? `Boss's notes: ${ctx.details.notes}\n` : ''}${ctx.extra ? `Requirements from the client: ${ctx.extra}\n` : ''}${ctx.previous ? `Current wording (change only what is asked):\n${JSON.stringify(ctx.previous)}\nWhat to change: ${ctx.change}\n` : ''}${avoid.length ? `Lines other sites already use (do not reuse them or close variants): ${avoid.join(' | ')}\n` : ''}${ctx.details.menu.length ? 'The real menu is given separately; do not write a sample menu (return an empty list).' : `Write a short sample ${prof.labels.menu} of 2-3 categories with 3-5 typical items each, without prices.`}${ctx.own && !ctx.details.menu.length ? `\nIn ownMenu, copy the dishes or services and prices exactly as written on its own website, at most ${ctx.shortMenu ? 12 : 30} items in all with descriptions of at most 8 words (empty list if the page has none).` : '\nReturn ownMenu as an empty list.'}`,
    schema: obj({
      eyebrow: str('Short line above the title, e.g. the kind of place and the street'),
      heroTitle: str(), heroSub: str('One line'), heroLate: str('Closing line of the opening scene'), heroButton: str('2-4 words'),
      marquee1: arr(str()), marquee2: arr(str()),
      storyHead: str('One sentence'), storyLead: str('Two sentences'), typewriter: arr(str('Short line')),
      processEyebrow: str(), processHead: str(), process: arr(obj({ title: str(), text: str('One sentence') })),
      signaturesHead: str(), signatures: arr(obj({ title: str(), text: str('One sentence') })),
      menuHead: str(), trailHead: str(), reserveHead: str(), reserveLead: str(), visitHead: str(),
      sampleMenu: arr(obj({ category: str(), items: arr(obj({ name: str(), desc: str(), tags: arr(str()) })) })),
      ownMenu: arr(obj({ category: str(), items: arr(obj({ name: str(), desc: str(), price: str('Price exactly as written, or empty') })) })),
    }),
  }));
  const texts = [out.eyebrow, out.heroTitle, out.heroSub, out.heroLate, out.storyHead, out.storyLead, ...out.process.map((p) => p.text), ...out.signatures.map((s) => s.text)];
  const bad = texts.find((t) => BAD.test(t || ''));
  if (bad) throw new Error(`the wording had a claim or placeholder ("${bad.slice(0, 60)}")`);
  if (out.process.length < 4 || out.signatures.length < 4 || out.marquee1.length < 3) throw new Error('the wording came back incomplete');
  return out;
}

/**
 * Build (or rebuild) the website for one lead. Returns { output fields } for addOutput, or throws.
 * opts: { task, demo, extra (client requirements), previous (spec), change (what to change), newLook, newPhotos }
 */
export async function buildCinematicSite(lead, opts = {}) {
  const tags = (await freshTags(lead.source_ref)) || JSON.parse(lead.details || '{}');
  // Its own public website (when it has one) is the best source of real facts, dishes and prices.
  const own = lead.website && !opts.previous?.ownSite ? await readPage(lead.website).catch(() => null) : opts.previous?.ownSite || null;
  const hoursRaw = tags.opening_hours || lead.hours || null;
  if (tags.opening_hours) updateLead(lead.id, { hours: tags.opening_hours, details: JSON.stringify(usefulTags(tags)) });
  const details = getDetails(lead.id);
  const prev = opts.previous || null;
  const seed = opts.newLook || opts.newPhotos ? `${lead.id}:${Date.now()}` : lead.id;
  const brand = prev && !opts.newLook ? prev.brand : opts.newLook ? makeBrand({ category: lead.category, seed, avoid: [prev?.brand?.look].filter(Boolean) }) : brandFor(lead);
  const pics = prev?.photos && !opts.newPhotos ? { photos: prev.photos, credits: prev.credits, sources: prev.sources } : pickPhotos({ category: lead.category, leadId: lead.id, seed, cuisine: tags.cuisine, name: lead.name, beauty: tags.beauty });
  // The opening video: kept on a rebuild unless new photos are asked for.
  const video = prev && !opts.newPhotos && prev.video !== undefined ? prev.video : pickVideo({ category: lead.category, cuisine: tags.cuisine, leadId: lead.id, seed });
  const copy = prev?.copy && !opts.change && !opts.extra && !opts.rewrite ? prev.copy : await writeCopy(lead, { tags: { ...usefulTags(tags), ...(tags.description ? { description: tags.description } : {}) }, own, details, extra: opts.extra, previous: prev?.copy, change: opts.change });
  const prof = profileFor(lead.category);
  // Its real menu: from the Boss first, then from its own website, otherwise a labelled sample.
  const ownMenu = (copy.ownMenu || []).filter((c) => c.items?.length).map((c) => ({ category: c.category, items: c.items.slice(0, 30).map((i) => ({ name: i.name, desc: i.desc || '', price: /\d/.test(i.price || '') ? Number(String(i.price).replace(',', '.').replace(/[^\d.]/g, '')) || null : null, tags: [] })) }));
  const menu = details.menu.length ? details.menu : ownMenu.length ? ownMenu : (copy.sampleMenu || prev?.menu || []).slice(0, 4).map((c) => ({ category: c.category, items: c.items.slice(0, 6).map((i) => ({ name: i.name, desc: i.desc, price: null, tags: i.tags || [] })) }));
  const priceOf = (name) => details.menu.flatMap((c) => c.items).find((i) => i.name.toLowerCase() === String(name).toLowerCase())?.price;
  // Each signature panel and menu item shows its own dish (pasta shows pasta, not coffee).
  const signatures = copy.signatures.map((s) => ({ ...s, price: priceOf(s.title) != null ? `€${priceOf(s.title)}` : '' }));
  const dish = matchDishPhotos({ photos: pics.photos, signatures, menu, seed, category: lead.category, cuisine: tags.cuisine, name: lead.name, beauty: tags.beauty });
  const slug = opts.slug || prev?.slug;
  const spec = {
    template: 'cinematic',
    slug,
    demo: opts.demo ?? prev?.demo ?? true,
    lang: /^latvian/i.test(outreachLanguage()) ? 'lv' : /^russian/i.test(outreachLanguage()) ? 'ru' : 'en',
    business: {
      name: lead.name, shortName: lead.name.length > 22 ? lead.name.split(/\s+/).slice(0, 2).join(' ') : lead.name, category: lead.category,
      address: lead.address, phone: String(lead.phone || '').split(/[;,]/)[0].trim(), email: String(lead.email || '').split(/[;,\s]/)[0].trim(),
      hours: templateHours(parseHours(hoursRaw)), hoursText: hoursRaw, mapsUrl: MAPS(lead), socials: socials(lead),
      handle: lead.instagram ? `@${String(lead.instagram).replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/[@/]/g, '')}` : '', orderUrl: details.orderUrl || null,
    },
    profile: details.takesBookings === null ? {} : { takesBookings: details.takesBookings },
    brand,
    copy: { ...copy, signatures },
    menu: dish.menu,
    menuSample: !details.menu.length && !ownMenu.length,
    ownSite: own,
    layout: prev?.layout && !opts.newLook ? prev.layout : makeLayout(rng(`${seed}:layout`)),
    // Its own motion style, fitting the business: kept on a rebuild, clearly different with a new look.
    motion: prev?.motion && !opts.newLook ? prev.motion : pickMotion({ category: lead.category, seed: `${seed}:${lead.name}`, avoid: opts.newLook ? prev?.motion : null }),
    reviews: details.reviews,
    facts: { ...chatFacts(tags, details), ...(prev?.facts || {}) },
    photos: video?.poster ? { ...dish.photos, hero: { ...dish.photos.hero, shot1: { src: video.poster, focus: video.focus || [0.5, 0.5], steam: [0.5, 0.45] } } } : dish.photos,
    video,
    credits: [...new Map([...(pics.credits || []), ...dish.credits].map((c) => [c.by, c])).values()],
    sources: [...(own ? [{ fact: 'wording, dishes and prices', source: own.url }] : []), ...(pics.sources || []), ...dish.sources.filter((d) => !(pics.sources || []).some((x) => x.src === d.src)), ...(video ? [{ src: video.src, by: video.by, source: video.source, licence: video.licence }] : []), ...(details.story || []).map((s) => ({ fact: s.fact, source: s.source })), { fact: 'name, address, phone, hours, services', source: `OpenStreetMap ${lead.source_ref || ''}, read ${nowIso().slice(0, 10)}` }],
    labels: prof.labels,
    // The restaurant's largest group for online bookings (its booking settings).
    bookingRules: { maxGuests: details.bookings?.maxGuests || null },
    builtAt: nowIso(),
  };
  // The client's own contact details, name and words, when they gave them, win over what we found or wrote.
  return applySiteText(applyContact(spec, lead, details.contact), details.site);
}

/** Draw a spec to its file. `file` is the page's name in the site's folder. */
export function writeSite(spec, file) {
  writeFile(join(SITES_DIR, spec.slug), file, renderCinematic(spec));
  return `/sites/${spec.slug}/${file === 'index.html' ? '' : file}`;
}

export const leadOfSite = (o) => (o?.lead_id ? getLead(o.lead_id) : null);
