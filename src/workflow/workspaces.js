// Workspaces: one per client who said yes. Everything for their own website, landing page and QR menu:
// their needs (from all their emails), the materials the Boss adds, a plan Arturs proposes, the Boss's
// approval (nothing is built before it), the review, the final touch and publishing.

import { decrypt, encrypt } from '../security/crypto.js';
import { join } from 'node:path';
import { arr, generateJson, obj, str } from '../ai/index.js';
import { db, nowIso } from '../db/index.js';
import { addOutput, editOutput, getLead, getOutput, setOutputStatus, updateLead } from '../db/records.js';
import { PAIRINGS, contrast, fitColour, makeBrand } from '../employees/brand.js';
import { hasPhotoFor } from '../photos/dishes.js';
import { mediaSrc } from '../photos/library.js';
import { auditPhotos } from '../photos/audit.js';
import { DEFAULT_ORDER, SECTION_NAMES, renderCinematic } from '../employees/cinematic.js';
import { SITES_DIR, outreachLanguage, writeFile } from '../employees/common.js';
import { withoutKit } from '../employees/kit.js';
import { renderMenuPage } from '../employees/qrmenu.js';
import { applyContact, buildCinematicSite, getDetails } from '../employees/sitebuild.js';
import { BlockedError } from './errors.js';
import { baseUrl, siteSlugFor } from './packages.js';
import { createTask } from './tasks.js';

export class WorkspaceError extends Error {}

export const STAGES = ['Collecting', 'Plan ready', 'Building', 'Review', 'Final touch', 'Published'];
export const ROLES = { menu: 'Menu dish', interior: 'Interior', seating: 'Seating and patio', exterior: 'Outside and street', logo: 'Logo', hero: 'Opening shot', photo: 'Other photo', video: 'Opening video' };
const DELIVERABLES = { website: true, landing: false, qrmenu: false, ordering: false };

const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const row = (id) => db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id) ?? null;

export function ensureWorkspace(leadId, note = null) {
  const lead = getLead(leadId);
  if (!lead) throw new WorkspaceError('Unknown business.');
  let w = db.prepare("SELECT * FROM workspaces WHERE lead_id = ? AND status != 'Published' ORDER BY id DESC LIMIT 1").get(leadId);
  if (!w) {
    const now = nowIso();
    const id = Number(db.prepare('INSERT INTO workspaces(lead_id, title, status, deliverables, wishes, plan, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)').run(leadId, lead.name, 'Collecting', JSON.stringify(DELIVERABLES), '{}', null, now, now).lastInsertRowid);
    w = row(id);
    say(id, 'Mara', `Opened this workspace for ${lead.name}. Add what they want and their photos; Arturs proposes a plan, and nothing is built until you approve it.`);
  }
  if (note) say(w.id, note.who, note.text);
  return w;
}

/** A message in the workspace. audience 'client' = the client sees it too in their login. */
export function say(id, who, text, audience = 'team') {
  db.prepare('INSERT INTO workspace_messages(workspace_id, who, text, at, audience) VALUES(?,?,?,?,?)').run(id, who, encrypt(String(text).slice(0, 4000), 'workspace-message'), nowIso(), audience === 'client' ? 'client' : 'team');
  db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(nowIso(), id);
}

function setStatus(id, status) {
  db.prepare('UPDATE workspaces SET status = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), id);
}

/** Every email to and from the client, oldest first. */
function clientMail(leadId) {
  const sent = db.prepare("SELECT s.sent_at AS at, o.body FROM sent_messages s JOIN outputs o ON o.id = s.output_id WHERE s.lead_id = ?").all(leadId).map((m) => ({ at: m.at, who: 'Us', text: m.body }));
  const got = db.prepare('SELECT received_at AS at, body FROM received_messages WHERE lead_id = ?').all(leadId).map((m) => ({ at: m.at, who: 'Client', text: m.body }));
  return [...sent, ...got].sort((a, b) => a.at.localeCompare(b.at));
}

/** Janis's requirement briefs for this client, newest first. */
const briefs = (leadId) => db.prepare("SELECT body, created_at FROM outputs WHERE lead_id = ? AND kind = 'brief' ORDER BY id DESC").all(leadId).map((b) => ({ at: b.created_at, ...parse(b.body, {}) }));

export function materials(leadId) {
  return db.prepare("SELECT id, token, role, alt, source, licence, url, created_at FROM media WHERE kind = 'photo' AND lead_id = ? ORDER BY id").all(leadId).map((m) => ({ ...m, src: mediaSrc(m) }));
}

export function getWorkspace(id) {
  const w = row(id);
  if (!w) return null;
  const lead = getLead(w.lead_id);
  const out = (oid) => (oid ? getOutput(oid) : null);
  const site = out(w.site_output_id);
  const extra = parse(w.extra, {});
  return {
    ...w,
    deliverables: { ...DELIVERABLES, ...parse(w.deliverables, {}) },
    wishes: parse(w.wishes, {}),
    plan: parse(w.plan, null),
    extra,
    lead,
    details: getDetails(w.lead_id),
    mail: clientMail(w.lead_id),
    briefs: briefs(w.lead_id),
    materials: materials(w.lead_id),
    messages: db.prepare('SELECT * FROM workspace_messages WHERE workspace_id = ? ORDER BY id').all(id).map((m) => ({ ...m, text: decrypt(m.text, 'workspace-message') })),
    tasks: db.prepare("SELECT task_id, agent, title, status, blocked_reason, output_summary FROM tasks WHERE description LIKE ? ORDER BY id").all(`%WORKSPACE: ${id}\n%`),
    previews: site ? { website: site.path, landing: extra.landingPath || null, menu: extra.menuPath || null, status: site.status } : null,
    publicUrls: w.status === 'Published' ? { website: `${baseUrl()}/sites/${extra.slug}/`, landing: extra.landingPath ? `${baseUrl()}/sites/${extra.slug}/landing.html` : null, menu: extra.menuPath ? `${baseUrl()}/sites/${extra.slug}/menu.html` : null } : null,
    sectionNames: SECTION_NAMES,
    roles: ROLES,
    fonts: Object.entries(PAIRINGS).map(([k, p]) => ({ key: k, label: `${p.display} + ${p.body}`, note: p.note })),
  };
}

export const listWorkspaces = () => db.prepare('SELECT w.*, l.name AS lead_name, l.category, l.email FROM workspaces w JOIN leads l ON l.id = w.lead_id ORDER BY w.updated_at DESC').all().map((w) => ({ ...w, deliverables: { ...DELIVERABLES, ...parse(w.deliverables, {}) } }));

/** The Boss's settings: what to make, and the client's wishes (colours, style, notes). */
export function updateWorkspace(id, { deliverables, wishes, plan }) {
  const w = row(id);
  if (!w) throw new WorkspaceError('Workspace not found.');
  if (w.status === 'Building') throw new WorkspaceError('Arturs is building it now. Wait until it is in Review.');
  if (deliverables) {
    const d = Object.fromEntries(Object.keys(DELIVERABLES).map((k) => [k, Boolean(deliverables[k])]));
    if (d.ordering) d.qrmenu = true;
    db.prepare('UPDATE workspaces SET deliverables = ? WHERE id = ?').run(JSON.stringify(d), id);
  }
  if (wishes) {
    const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : null);
    const clean = { colors: (wishes.colors || []).map(hex).filter(Boolean).slice(0, 3), style: ['', 'dark', 'rich', 'bold', 'cream'].includes(wishes.style) ? wishes.style : '', fonts: PAIRINGS[wishes.fonts] ? wishes.fonts : '', notes: String(wishes.notes || '').slice(0, 3000) };
    db.prepare('UPDATE workspaces SET wishes = ? WHERE id = ?').run(JSON.stringify(clean), id);
  }
  if (plan) db.prepare('UPDATE workspaces SET plan = ? WHERE id = ?').run(JSON.stringify(cleanPlan(plan)), id);
  db.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').run(nowIso(), id);
  return getWorkspace(id);
}

const KINDS = ['text', 'list', 'faq', 'gallery'];
function cleanPlan(p) {
  const line = (v, n = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const custom = (p.custom || []).slice(0, 6).map((s, i) => ({
    id: `x${i + 1}`, title: line(s.title, 80), eyebrow: line(s.eyebrow, 40), kind: KINDS.includes(s.kind) ? s.kind : 'text', nav: line(s.nav, 20),
    text: String(s.text || '').trim().slice(0, 1500), items: (s.items || []).slice(0, 12).map((it) => ({ title: line(it.title, 80), text: line(it.text, 400) })).filter((it) => it.title),
  })).filter((s) => s.title);
  const ids = [...DEFAULT_ORDER, ...custom.map((s) => s.id)];
  const order = (p.order || DEFAULT_ORDER).filter((k) => ids.includes(k));
  for (const s of custom) if (!order.includes(s.id)) order.splice(Math.max(1, order.indexOf('menu')), 0, s.id);
  return { summary: line(p.summary, 600), order, hidden: (p.hidden || []).filter((k) => DEFAULT_ORDER.includes(k)), custom, questions: (p.questions || []).map((q) => line(q, 200)).filter(Boolean).slice(0, 8) };
}

const needsText = (w) => [
  ...w.briefs.slice(0, 2).map((b) => `Requirements (from the emails): ${JSON.stringify(b)}`),
  ...w.mail.filter((m) => m.who === 'Client').map((m) => `Client wrote: """${String(m.text).slice(0, 1500)}"""`),
  ...w.messages.filter((m) => m.who === 'Boss' || m.who === 'Client').map((m) => `${m.who === 'Client' ? 'Client (in their login)' : 'Boss'}: ${m.text}`),
  w.wishes.notes ? `Wishes noted by the Boss: ${w.wishes.notes}` : '',
].filter(Boolean).join('\n');

/** Arturs reads everything and proposes what to build: sections to keep, drop and add, and questions left. */
export async function proposePlan(id) {
  const w = getWorkspace(id);
  if (!w) throw new WorkspaceError('Workspace not found.');
  const out = await withoutKit(() => generateJson({
    system: `You are Arturs, web builder at OpenSign AI. Plan the client's own website from what they asked for. The template has these sections: ${Object.entries(SECTION_NAMES).map(([k, v]) => `${k} (${v})`).join(', ')}. Keep the ones that serve the client, hide the ones that don't, order them, and add custom sections only for things the client asked for (for example: catering, events, team, frequently asked questions, delivery area). Custom section kinds: text, list, faq, gallery. Never invent facts or promises: custom text uses only what the client or the Boss said, nearly word for word (never add delivery, freshness, prices, times or areas nobody mentioned). If only a topic is known, write one plain sentence such as "Ask us about office catering." and add a question for the client. Language: ${outreachLanguage()}.`,
    prompt: `Business: ${w.lead.name} (${w.lead.category}), ${w.lead.address || 'Riga'}\nTo make: ${Object.entries(w.deliverables).filter(([, v]) => v).map(([k]) => k).join(', ')}\nMaterials added: ${Object.entries(w.materials.reduce((a, m) => ({ ...a, [m.role]: (a[m.role] || 0) + 1 }), {})).map(([k, n]) => `${n} ${ROLES[k] || k}`).join(', ') || 'none yet'}\nReal menu items: ${w.details.menu.reduce((s, c) => s + c.items.length, 0)}\n${needsText(w) || 'No requirements written down yet.'}`,
    schema: obj({ summary: str('Two or three sentences for the Boss'), order: arr(str()), hidden: arr(str()), custom: arr(obj({ title: str(), eyebrow: str(), kind: { type: 'string', enum: KINDS }, nav: str('Short menu label, or empty'), text: str(), items: arr(obj({ title: str(), text: str() })) })), questions: arr(str('Something still to ask the client')) }),
  }));
  const plan = cleanPlan(out);
  db.prepare('UPDATE workspaces SET plan = ?, status = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(plan), 'Plan ready', nowIso(), id);
  say(id, 'Arturs', `Plan ready: ${plan.summary}${plan.questions.length ? ` Still to ask the client: ${plan.questions.join(' ')}` : ''}`);
  return getWorkspace(id);
}

/** The Boss approves: only now does Arturs build. */
export function approveBuild(id) {
  const w = getWorkspace(id);
  if (!w) throw new WorkspaceError('Workspace not found.');
  if (!w.plan) throw new WorkspaceError('Ask Arturs for a plan first, or write one.');
  if (w.status === 'Building') throw new WorkspaceError('It is being built already.');
  setStatus(id, 'Building');
  say(id, 'Boss', 'Approved the plan. Build it.');
  return createTask({ agent: 'Arturs', title: `Build the client project for ${w.lead.name}`, description: `Build what the workspace asks for: ${Object.entries(w.deliverables).filter(([, v]) => v).map(([k]) => k).join(', ')}.\nWORKSPACE: ${id}\n`, priority: 'High', assignedBy: 'Boss', leadId: w.lead_id });
}

export const isWorkspaceBuild = (t) => /^Build the client project for /.test(t.title) && /WORKSPACE: \d+/.test(t.description || '');

const near = (a, b) => { const x = String(a).toLowerCase().trim(); const y = String(b).toLowerCase().trim(); return x && y && (x === y || x.includes(y) || y.includes(x)); };

const ownPhotoList = (materials) => { const by = (role) => materials.filter((m) => m.role === role).map((m) => m.src); return [...by('interior'), ...by('seating'), ...by('exterior'), ...by('photo'), ...by('menu')]; };

/**
 * The business's own photos (added by the Boss or by the client) go where they fit: interior into the story,
 * seating by the booking form, outside as the visit backdrop, dishes on the signatures and the menu.
 * Starts each time from the photos the site had before any of theirs, so a removed photo leaves no gap.
 */
export function placeOwnPhotos(spec, materials) {
  if (!spec.libraryPhotos) spec.libraryPhotos = JSON.parse(JSON.stringify(spec.photos));
  const base = JSON.parse(JSON.stringify(spec.libraryPhotos));
  const by = (role) => materials.filter((m) => m.role === role).map((m) => m.src);
  const p = { ...spec.photos, ...base };
  const take = (role, fallback) => by(role)[0] || fallback;
  p.story = take('interior', p.story);
  p.reserve = take('seating', p.reserve);
  p.visit = take('exterior', p.visit);
  const own = ownPhotoList(materials);
  if (own.length) {
    p.social = [...own, ...(p.social || [])].slice(0, 6);
    p.trail = [...by('menu'), ...own, ...(p.trail || [])].slice(0, 8);
    // A favourite gets the photo named for it; other dish photos fill the rest in turn.
    const named = (title) => materials.find((m) => m.role === 'menu' && near(m.alt, title))?.src;
    const titles = (spec.copy?.signatures || []).map((x) => x.title);
    const spare = materials.filter((m) => m.role === 'menu' && !titles.some((t) => near(m.alt, t))).map((m) => m.src);
    p.signatures = (p.signatures || []).map((x, i) => named(titles[i]) || spare.shift() || x);
    p.process = (p.process || []).map((x, i) => [...by('interior'), ...by('seating')][i] || x);
  }
  if (by('hero')[0]) p.hero = { ...p.hero, shot1: { src: by('hero')[0], focus: [0.5, 0.5], steam: [0.5, 0.42] } };
  spec.photos = p;
  // Their logo, in place of the name at the top of the page.
  spec.business = { ...spec.business, logo: by('logo')[0] || null };
  // Their own opening photo shows instead of our opening video; without one, the video comes back.
  if (!('libraryVideo' in spec)) spec.libraryVideo = spec.video ?? null;
  spec.video = by('hero')[0] ? null : spec.libraryVideo;
  // Menu photos: a dish photo added under the dish's name, else a library photo of that dish.
  const menuPhotos = materials.filter((m) => m.role === 'menu');
  spec.menu = (spec.menu || []).map((c) => ({ ...c, items: (c.items || []).map((it) => ({ ...it, photo: menuPhotos.find((m) => near(m.alt, it.name))?.src || (String(it.photo || '').startsWith('/media/') ? null : it.photo) || null })) }));
  return spec;
}

/** Arturs builds, from the approved plan, with the client's photos, menu and colours. */
export async function buildWorkspace(task) {
  const id = Number(/WORKSPACE: (\d+)/.exec(task.description)[1]);
  const w = getWorkspace(id);
  if (!w) throw new BlockedError('The workspace is gone.');
  try {
    const lead = w.lead;
    const slug = w.extra.slug || siteSlugFor(lead);
    const prevOut = w.site_output_id ? getOutput(w.site_output_id) : null;
    const prev = prevOut ? parse(prevOut.body, null) : null;
    const spec = await buildCinematicSite(lead, { slug, demo: true, previous: prev, rewrite: true, newPhotos: !prev, extra: needsText(w).slice(0, 5000) });
    // The client's look: their colours and style where they gave them, otherwise the agency's.
    const wish = w.wishes;
    if (wish.style || wish.fonts || wish.colors?.length) {
      const b = makeBrand({ category: lead.category, seed: `${lead.id}:client`, pick: wish.fonts || spec.brand.look, mood: wish.style || spec.brand.mood });
      spec.brand = { ...b, grade: spec.brand.grade };
      const [c1, c2, c3] = wish.colors || [];
      const col = spec.brand.colors;
      // Their background colour, with text recoloured to stay readable on it.
      if (c2) {
        col.bg = c2;
        col.bg2 = c2;
        const dark = contrast('#ffffff', c2) > contrast('#111111', c2);
        col.ink = dark ? '#f6f1ea' : '#1c1612';
        col.muted = fitColour(dark ? '#cfc6bb' : '#5a5048', c2, 4.6);
        col.soft = dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';
        col.field = dark ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.6)';
      }
      // Their main colour for buttons and accents, just light or dark enough to read.
      if (c1) col.accent = fitColour(c1, col.bg);
      // Their second colour, or a deeper or lighter shade of their main one.
      if (c3) col.accent2 = fitColour(c3, col.bg, 2.2);
      else if (c1) col.accent2 = fitColour(c1, col.bg, 4.5);
      col.onAccent = contrast('#ffffff', col.accent) >= contrast('#111111', col.accent) ? '#ffffff' : '#111111';
    }
    // The photos the site had before any of the business's own: kept from the last build unless new ones were picked.
    // The photos the site had before any of the business's own. New wording brings new favourites, so their
    // pictures come from this build (matched to the new names), never from the old base.
    if (prev?.libraryPhotos) {
      spec.libraryPhotos = { ...prev.libraryPhotos, signatures: (spec.photos?.signatures || []).map((x, i) => (String(x).startsWith('/media/') ? prev.libraryPhotos.signatures?.[i] ?? x : x)) };
      if ('libraryVideo' in prev) spec.libraryVideo = prev.libraryVideo;
    }
    placeOwnPhotos(spec, w.materials);
    const own = ownPhotoList(w.materials);
    const p = spec.photos;
    spec.layout = { order: w.plan.order, hidden: w.plan.hidden, custom: w.plan.custom.map((s) => (s.kind === 'gallery' ? { ...s, photos: own.length ? own : p.social } : s)) };
    spec.ordering = Boolean(w.deliverables.ordering);
    spec.workspace = id;
    spec.credits = own.length ? [...(spec.credits || [])] : spec.credits;

    const dir = join(SITES_DIR, slug);
    const tag = task.task_id.toLowerCase();
    let site = null;
    const extra = { ...w.extra, slug };
    if (w.deliverables.website || !w.deliverables.landing) {
      writeFile(dir, `draft-${tag}.html`, renderCinematic(spec));
      site = { path: `/sites/${slug}/draft-${tag}.html` };
    }
    if (w.deliverables.landing) {
      // The landing page: one screen of opening, the signatures, the menu and how to book or find them.
      const landing = { ...spec, layout: { order: ['signatures', 'menu', ...w.plan.custom.map((s) => s.id), 'reserve'], hidden: [], custom: spec.layout.custom } };
      writeFile(dir, `draft-landing-${tag}.html`, renderCinematic(landing));
      extra.landingPath = `/sites/${slug}/draft-landing-${tag}.html`;
      if (!site) site = { path: extra.landingPath };
    }
    if (w.deliverables.qrmenu) {
      writeFile(dir, `draft-menu-${tag}.html`, menuPage(spec, w));
      extra.menuPath = `/sites/${slug}/draft-menu-${tag}.html`;
    }
    const body = JSON.stringify(spec, null, 2);
    let outId = w.site_output_id;
    if (prevOut) editOutput(prevOut.id, { body, title: `Client site: ${lead.name}` }), db.prepare("UPDATE outputs SET path = ?, status = 'draft', task_id = ? WHERE id = ?").run(site.path, task.task_id, prevOut.id);
    else outId = addOutput({ task_id: task.task_id, agent: 'Arturs', kind: 'site', title: `Client site: ${lead.name}`, body, path: site.path, lead_id: lead.id, client_slug: slug, status: 'draft' }).id;
    db.prepare('UPDATE workspaces SET site_output_id = ?, extra = ?, status = ?, updated_at = ? WHERE id = ?').run(outId, JSON.stringify(extra), 'Review', nowIso(), id);
    // Favourites with no real photo (none of theirs named for it, none in the library): ask the client for one.
    const noPhoto = (spec.copy?.signatures || []).map((x) => x.title).filter((t) => t && !hasPhotoFor(t, w.materials));
    if (noPhoto.length) {
      const list = noPhoto.join(', ');
      say(id, 'Arturs', `I have no real photo of ${list}, so ${noPhoto.length === 1 ? 'it shows' : 'they show'} a similar picture for now. Could you upload ${noPhoto.length === 1 ? 'one' : 'them'}? In My business, open Photos, choose "A dish or service" and write "${noPhoto[0]}" as its name.`, 'client');
    }
    const made = [site && 'the website', extra.landingPath && 'the landing page', extra.menuPath && `the QR menu${spec.ordering ? ' with ordering' : ''}`].filter(Boolean).join(', ');
    say(id, 'Arturs', `Built ${made}. Open the previews, tell me what to change, or send it to Claude for the final touch.`);
    return { summary: `Built ${made} for ${lead.name}. It waits in the workspace for your review.`, outputLink: `/app#workspace?id=${id}` };
  } catch (err) {
    setStatus(id, 'Plan ready');
    say(id, 'Arturs', `I could not finish the build: ${err.message}`);
    throw err;
  }
}

/** The QR menu page from a site's spec. */
export function menuPage(spec, w, demo = true) {
  spec = auditPhotos(spec).spec;
  const cover = w?.materials?.find((m) => ['interior', 'exterior', 'hero'].includes(m.role))?.src || spec.photos?.hero?.shot1?.src || null;
  return renderMenuPage({ slug: spec.slug, demo, ordering: spec.ordering, business: spec.business, brand: spec.brand, cover, menu: spec.menu, labels: { ...spec.labels, tagline: spec.copy?.heroSub } });
}

/** A summary to paste into Claude for the final touch. */
export function finalTouch(id) {
  const w = getWorkspace(id);
  if (!w?.previews) throw new WorkspaceError('Build it first.');
  setStatus(id, 'Final touch');
  say(id, 'Boss', 'Sent to Claude for the final touch.');
  const text = `# Final touch: ${w.lead.name} (workspace ${id})

Please finish this client's pages in the OpenSign AI code (opensign-live), then tell me what you changed.

- Business: ${w.lead.name}, ${w.lead.category}, ${w.lead.address || 'Riga'}
- To make: ${Object.entries(w.deliverables).filter(([, v]) => v).map(([k]) => k).join(', ')}
- Previews: ${[w.previews.website, w.previews.landing, w.previews.menu].filter(Boolean).map((p) => baseUrl() + p).join(' , ')}
- Site output id: ${w.site_output_id} (its body is the page spec; templates/cinematic and src/employees/cinematic.js draw it)
- Plan: ${w.plan?.summary || '-'}
- Sections in order: ${(w.plan?.order || []).join(', ')}; hidden: ${(w.plan?.hidden || []).join(', ') || 'none'}
- Client's colours and style: ${JSON.stringify(w.wishes)}
- Photos added: ${w.materials.map((m) => `${ROLES[m.role] || m.role}${m.alt ? ` "${m.alt}"` : ''} (${m.src})`).join('; ') || 'none'}
- Real menu items with prices: ${w.details.menu.reduce((s, c) => s + c.items.length, 0)}

## What the client asked for
${needsText(w) || '(nothing written down)'}

## Conversation in the workspace
${w.messages.map((m) => `- ${m.who}: ${m.text}`).join('\n')}
`;
  db.prepare('UPDATE workspaces SET handoff = ? WHERE id = ?').run(text, id);
  return { text };
}

const landingOf = (spec) => ({ ...spec, layout: { order: ['signatures', 'menu', ...(spec.layout?.custom || []).map((s) => s.id), 'reserve'], hidden: [], custom: spec.layout?.custom || [] } });

/** Writes the client's pages from a spec: the live pages once published, otherwise the current drafts. */
export function writePages(w, spec, live) {
  const dir = join(SITES_DIR, spec.slug);
  if (live) {
    if (w.deliverables.website || !w.deliverables.landing) writeFile(dir, 'index.html', renderCinematic(spec));
    if (w.deliverables.landing) {
      writeFile(dir, 'landing.html', renderCinematic(landingOf(spec)));
      if (!w.deliverables.website) writeFile(dir, 'index.html', renderCinematic(landingOf(spec)));
    }
    if (w.deliverables.qrmenu) writeFile(dir, 'menu.html', menuPage(spec, w, false));
    return;
  }
  // A page file by name; a demo at the site's own address (ending in /) is its index.html.
  const file = (p) => (p && /\.html$/.test(p) ? p.split('/').pop() : p && /^\/sites\/[a-z0-9-]+\/$/.test(p) ? 'index.html' : null);
  if (file(w.previews?.website)) writeFile(dir, file(w.previews.website), renderCinematic(spec));
  if (file(w.extra.landingPath)) writeFile(dir, file(w.extra.landingPath), renderCinematic(landingOf(spec)));
  if (file(w.extra.menuPath)) writeFile(dir, file(w.extra.menuPath), menuPage(spec, w, true));
}

/** New contact details (phone, email, hours, links) go straight into the pages already made. No AI, no rebuild. */
export function refreshContact(id) {
  const w = getWorkspace(id);
  if (!w?.site_output_id) return false;
  const o = getOutput(w.site_output_id);
  const before = parse(o.body, null);
  if (!before?.slug) return false;
  const spec = applyContact(before, w.lead, w.details.contact);
  writePages(w, spec, w.status === 'Published');
  editOutput(o.id, { body: JSON.stringify(spec, null, 2) });
  return true;
}

/** Put the client's pages online for the business: the demo notice goes, bookings and orders become real. */
export function publishWorkspace(id) {
  const w = getWorkspace(id);
  if (!w?.site_output_id) throw new WorkspaceError('Build it first.');
  const o = getOutput(w.site_output_id);
  const spec = { ...parse(o.body, {}), demo: false };
  const slug = spec.slug;
  writePages(w, spec, true);
  editOutput(o.id, { body: JSON.stringify(spec, null, 2) });
  db.prepare("UPDATE outputs SET path = ? WHERE id = ?").run(`/sites/${slug}/`, o.id);
  setOutputStatus(o.id, 'approved', 'Published from the workspace');
  db.prepare("UPDATE outputs SET status = 'offline' WHERE kind = 'site' AND client_slug = ? AND id != ? AND status IN ('approved','published')").run(slug, o.id);
  setStatus(id, 'Published');
  updateLead(w.lead_id, { status: 'Won' });
  say(id, 'Boss', 'Published for the business.');
  return getWorkspace(id);
}

// ---------- orders from the QR menu ----------

export function placeOrder(slug, body) {
  const o = db.prepare("SELECT * FROM outputs WHERE kind = 'site' AND client_slug = ? AND status IN ('approved','published') ORDER BY id DESC LIMIT 1").get(slug);
  const spec = o && parse(o.body, null);
  if (!spec?.ordering || spec.demo) throw new WorkspaceError('Ordering is not open here.');
  const items = spec.menu.flatMap((c, ci) => c.items.map((it, ii) => ({ id: `${ci}-${ii}`, name: it.name, price: it.price })));
  const lines = (Array.isArray(body.items) ? body.items : []).slice(0, 40).map((x) => ({ ...items.find((i) => i.id === x.id), q: Math.max(1, Math.min(20, Number(x.q) || 1)) })).filter((x) => x.name && x.price != null);
  if (!lines.length) throw new WorkspaceError('The order is empty.');
  const name = String(body.name || '').trim().slice(0, 60);
  if (name.length < 2) throw new WorkspaceError('Add a name for the order.');
  const total = Math.round(lines.reduce((s, l) => s + l.q * l.price, 0) * 100) / 100;
  const day = nowIso().slice(0, 10);
  const n = db.prepare('SELECT COUNT(*) n FROM orders WHERE client_slug = ? AND created_at >= ?').get(slug, day).n + 1;
  const number = `${n}`.padStart(3, '0');
  db.prepare('INSERT INTO orders(client_slug, number, items, total, place, table_no, name, contact, note, status, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(slug, number, JSON.stringify(lines.map(({ name: nm, price, q }) => ({ name: nm, price, q }))), total, body.where === 'pickup' ? 'pickup' : 'table', String(body.table || '').replace(/\D/g, '').slice(0, 4) || null, name, String(body.phone || '').slice(0, 30), String(body.note || '').slice(0, 300), 'New', nowIso());
  return { number, total };
}

export const listOrders = (slug) => (slug ? db.prepare('SELECT * FROM orders WHERE client_slug = ? ORDER BY id DESC LIMIT 300').all(slug) : db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 300').all()).map((o) => ({ ...o, items: parse(o.items, []) }));
export function setOrderStatus(id, status) {
  if (!['New', 'Preparing', 'Ready', 'Done', 'Cancelled'].includes(status)) throw new WorkspaceError('Unknown status.');
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
}
