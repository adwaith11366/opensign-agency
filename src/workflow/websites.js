// Every website the agency has made: the list, the Boss's edits, and taking one offline.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../db/index.js';
import { editOutput, getLead, getOutput } from '../db/records.js';
import { SITES_DIR, latestClientOutput, writeFile } from '../employees/common.js';
import { renderSite } from '../employees/arturs.js';
import { PROSPECT, baseUrl } from './packages.js';

export class WebsiteError extends Error {}

const LIVE = ['approved', 'published'];
const pageOf = (o) => { try { const p = JSON.parse(o.body); return p && Array.isArray(p.items) ? p : null; } catch { return null; } };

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
      name: page?.business_name || o.title.replace(/^Demo site: /, ''),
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
  // A live page that has Rita's chatbot keeps it.
  const chatbot = !m[2] && existsSync(join(dir, 'chatbot.json'));
  writeFile(dir, m[2] || 'index.html', renderSite(m[1], next, kit, { chatbot }));
  return editOutput(id, { body: JSON.stringify(next, null, 2), title: `Demo site: ${next.business_name}` });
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
