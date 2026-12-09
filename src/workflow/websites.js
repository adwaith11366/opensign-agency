// Every website the agency has made: the list, the Boss's edits, and taking one offline.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../db/index.js';
import { editOutput, getLead, getOutput } from '../db/records.js';
import { SITES_DIR, latestClientOutput, writeFile } from '../employees/common.js';
import { renderSite } from '../employees/arturs.js';
import { renderCinematic } from '../employees/cinematic.js';
import { PROSPECT, baseUrl } from './packages.js';

export class WebsiteError extends Error {}

const LIVE = ['approved', 'published'];
const pageOf = (o) => { try { const p = JSON.parse(o.body); return p && (Array.isArray(p.items) || p.template === 'cinematic') ? p : null; } catch { return null; } };
const cine = (p) => p?.template === 'cinematic';

/** One row per client site: its newest version, plus the address if a version is public. */
export function listWebsites() {
  const rows = db.prepare("SELECT * FROM outputs WHERE kind = 'site' AND client_slug IS NOT NULL AND status != 'rejected' ORDER BY id DESC").all();
  const seen = new Map();
  for (const o of rows) {
    const w = seen.get(o.client_slug);
    if (w) { w.online = w.online || LIVE.includes(o.status); continue; }
    const page = pageOf(o);
    const lead = o.lead_id ? getLead(o.lead_id) : null;
    seen.set(o.client_slug, {
      id: o.id,
      slug: o.client_slug,
      name: (cine(page) ? page.business.name : page?.business_name) || o.title.replace(/^Demo site: /, ''),
      template: cine(page) ? 'cinematic' : 'simple',
      look: cine(page) ? { fonts: page.brand.fonts, colors: page.brand.colors, mood: page.brand.mood, hero: page.photos?.hero?.shot1?.src || null, particles: page.brand.particles } : null,
      kind: page?.demo || o.platform === PROSPECT ? 'Demo for a found business' : 'Client site',
      status: o.status,
      online: LIVE.includes(o.status),
      path: o.path,
      url: `${baseUrl()}/sites/${o.client_slug}/`,
      page,
      lead_id: lead?.id ?? null,
      lead_status: lead?.status ?? null,
      email: lead?.email ?? null,
      task_id: o.task_id,
      bookings: db.prepare('SELECT COUNT(*) n FROM bookings WHERE client_slug = ?').get(o.client_slug).n,
      created_at: o.created_at,
      edited_at: o.edited_at,
    });
  }
  return [...seen.values()].map((w) => ({ ...w, state: w.status === 'draft' ? (w.online ? 'New version waiting' : 'Waiting for approval') : w.online ? 'Online' : 'Offline' }));
}

const line = (v, max = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Save the Boss's changes and draw the page again, in the same file. */
export function editWebsite(id, changes = {}) {
  const o = getOutput(id);
  if (!o || o.kind !== 'site') throw new WebsiteError('Website not found.');
  const page = pageOf(o);
  if (!page) throw new WebsiteError('This page was made before editing existed. Ask Arturs to build it again.');
  if (cine(page)) return editCinematic(o, page, changes);
  const next = { ...page };
  for (const k of ['business_name', 'tagline', 'address', 'phone', 'email']) if (changes[k] !== undefined) next[k] = line(changes[k]);
  if (changes.about !== undefined) next.about = String(changes.about).trim().slice(0, 3000);
  if (changes.hours !== undefined) {
    const hours = (Array.isArray(changes.hours) ? changes.hours : []).map((h) => line(h, 120)).filter(Boolean).slice(0, 14);
    // Changed hours no longer match the bookable times, so those go; the form then asks for a time.
    if (JSON.stringify(hours) !== JSON.stringify(page.hours)) next.hours_spec = null;
    next.hours = hours;
  }
  if (changes.items !== undefined) next.items = (Array.isArray(changes.items) ? changes.items : []).slice(0, 30).map((i) => ({ name: line(i.name, 120), description: line(i.description), price: line(i.price, 40) })).filter((i) => i.name);
  if (changes.demo !== undefined) next.demo = Boolean(changes.demo);
  if (changes.theme) {
    const t = { ...(page.theme || {}) };
    for (const k of ['main', 'dark']) if (/^#[0-9a-f]{6}$/i.test(changes.theme[k] || '')) t[k] = changes.theme[k];
    for (const k of ['heading_font', 'body_font']) if (/^[a-z0-9 ]{2,40}$/i.test(changes.theme[k] || '')) t[k] = changes.theme[k];
    next.theme = t;
  }
  if (!next.business_name) throw new WebsiteError('The website needs a name.');
  if (!next.items.length) throw new WebsiteError('Keep at least one item.');
  const m = /^\/sites\/([a-z0-9-]+)\/(draft-[a-z0-9-]+\.html)?$/.exec(o.path || '');
  if (!m) throw new WebsiteError('The page file is missing. Ask Arturs to build it again.');
  let kit = {};
  try { kit = JSON.parse(latestClientOutput(o.client_slug, 'brand_kit')?.body || '{}'); } catch { /* default look */ }
  const dir = join(SITES_DIR, m[1]);
  // A page that has Rita's chatbot keeps it.
  const chatbot = existsSync(join(dir, 'chatbot.json'));
  writeFile(dir, m[2] || 'index.html', renderSite(m[1], next, kit, { chatbot }));
  return editOutput(id, { body: JSON.stringify(next, null, 2), title: `Demo site: ${next.business_name}` });
}

const HEX = /^#[0-9a-f]{6}$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The Boss's changes to a cinematic page: words, menu, hours, colours, fonts, demo notice. */
function editCinematic(o, page, ch) {
  const next = structuredClone(page);
  const b = next.business;
  for (const k of ['name', 'address', 'phone', 'email']) if (ch[k] !== undefined) b[k] = line(ch[k]);
  if (ch.copy) for (const k of ['eyebrow', 'heroTitle', 'heroSub', 'heroLate', 'heroButton', 'storyHead', 'storyLead', 'processHead', 'signaturesHead', 'menuHead', 'reserveHead', 'reserveLead', 'visitHead']) if (ch.copy[k] !== undefined) next.copy[k] = line(ch.copy[k], 400);
  if (Array.isArray(ch.signatures)) next.copy.signatures = next.copy.signatures.map((s, i) => ({ ...s, ...(ch.signatures[i] ? { title: line(ch.signatures[i].title, 80), text: line(ch.signatures[i].text, 300), price: line(ch.signatures[i].price, 30) } : {}) }));
  if (Array.isArray(ch.menu)) {
    next.menu = ch.menu.slice(0, 12).map((c) => ({ category: line(c.category, 60), items: (c.items || []).slice(0, 40).map((i) => ({ name: line(i.name, 80), desc: line(i.desc, 200), price: i.price === '' || i.price == null || Number.isNaN(Number(i.price)) ? null : Number(i.price), tags: (Array.isArray(i.tags) ? i.tags : String(i.tags || '').split(',')).map((t) => line(t, 20)).filter(Boolean) })).filter((i) => i.name) })).filter((c) => c.category && c.items.length);
    if (ch.menuSample !== undefined) next.menuSample = Boolean(ch.menuSample);
  }
  if (ch.hours) {
    const h = {};
    for (let d = 0; d < 7; d++) {
      const v = ch.hours[d];
      if (!v || !v.open || !v.close) h[d] = null;
      else if (TIME.test(v.open) && TIME.test(v.close)) h[d] = { open: v.open, close: v.close };
      else throw new WebsiteError('Write times as HH:MM, for example 09:00.');
    }
    b.hours = h;
  }
  if (ch.colors) for (const k of ['bg', 'bg2', 'ink', 'muted', 'accent', 'accent2']) if (HEX.test(ch.colors[k] || '')) next.brand.colors[k] = ch.colors[k];
  if (ch.fonts) for (const k of ['display', 'body']) if (/^[a-z0-9 ]{2,40}$/i.test(ch.fonts[k] || '')) next.brand.fonts[k] = ch.fonts[k];
  if (ch.radius !== undefined && Number(ch.radius) >= 0 && Number(ch.radius) <= 40) next.brand.radius = Number(ch.radius);
  if (ch.particles && ['steam', 'embers', 'flour', 'bubbles', 'petals', 'none'].includes(ch.particles)) next.brand.particles = ch.particles;
  if (ch.demo !== undefined) next.demo = Boolean(ch.demo);
  // The Boss's words become the base the business's own texts go on top of.
  if (ch.copy || Array.isArray(ch.signatures)) next.aiCopy = structuredClone(next.copy);
  if (ch.name !== undefined) next.aiName = b.name;
  if (!b.name) throw new WebsiteError('The website needs a name.');
  const m = /^\/sites\/([a-z0-9-]+)\/(draft-[a-z0-9-]+\.html)?$/.exec(o.path || '');
  if (!m) throw new WebsiteError('The page file is missing. Ask Arturs to build it again.');
  writeFile(join(SITES_DIR, m[1]), m[2] || 'index.html', renderCinematic(next));
  return editOutput(o.id, { body: JSON.stringify(next, null, 2), title: `Demo site: ${b.name}` });
}

/** Rebuild a cinematic page now: a new look, new photos, or new words from the details the Boss added. */
export async function rebuildWebsite(id, { look = false, photos = false, words = false } = {}) {
  const o = getOutput(id);
  const page = o && pageOf(o);
  if (!o?.lead_id || !getLead(o.lead_id)) throw new WebsiteError('Only websites for a business in the leads list can be rebuilt.');
  const lead = getLead(o.lead_id);
  const { buildCinematicSite } = await import('../employees/sitebuild.js');
  // An older simple page becomes a cinematic one at the same address.
  const spec = cine(page)
    ? await buildCinematicSite(lead, { previous: page, slug: page.slug, newLook: look, newPhotos: photos, rewrite: words, demo: page.demo })
    : await buildCinematicSite(lead, { slug: o.client_slug, demo: page?.demo ?? true });
  const m = /^\/sites\/([a-z0-9-]+)\/(draft-[a-z0-9-]+\.html)?$/.exec(o.path || '');
  if (!m) throw new WebsiteError('The page file is missing.');
  writeFile(join(SITES_DIR, m[1]), m[2] || 'index.html', renderCinematic(spec));
  return editOutput(o.id, { body: JSON.stringify(spec, null, 2), title: `Demo site: ${lead.name}` });
}

/** Nobody but the Boss can open the site after this. */
export function takeOffline(slug) {
  return db.prepare("UPDATE outputs SET status = 'offline' WHERE kind = 'site' AND client_slug = ? AND status IN ('approved','published')").run(slug).changes;
}

/** Put the newest offline version back. */
export function putOnline(id) {
  const o = getOutput(id);
  if (!o || o.kind !== 'site' || o.status !== 'offline') throw new WebsiteError('Only an offline website can be put back online.');
  db.prepare("UPDATE outputs SET status = 'approved' WHERE id = ?").run(id);
  return getOutput(id);
}

/** The owner does not want us: their unasked-for demo goes offline. */
export function dropDemos(leadId) {
  return db.prepare("UPDATE outputs SET status = 'offline' WHERE kind = 'site' AND lead_id = ? AND platform = ? AND status IN ('approved','published','draft')").run(leadId, PROSPECT).changes;
}
