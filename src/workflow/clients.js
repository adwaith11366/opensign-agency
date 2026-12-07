// Client logins: the Boss gives a client their own username and password for one workspace. Signed in,
// the client sees only that project (where it is, what the team is doing, the drafts) and can send
// suggestions, change requests and questions, or approve the draft. Nothing else in the agency is visible.

import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { db, nowIso } from '../db/index.js';
import { SITES_DIR } from '../employees/common.js';
import { getOutput } from '../db/records.js';
import { parseHours } from '../employees/facts.js';
import { getDetails, saveDetails } from '../employees/sitebuild.js';
import { STAGES, getWorkspace, refreshContact, say } from './workspaces.js';

export class ClientError extends Error {}

const hash = (password, salt) => scryptSync(String(password), salt, 32).toString('hex');
// No look-alike letters or digits (0/O, 1/l/I), so a password read out over the phone still works.
const ABC = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRSTUVWXYZ23456789';
const newPassword = () => Array.from({ length: 12 }, () => ABC[randomInt(ABC.length)]).join('');
const slugName = (s) => String(s || 'client').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 14) || 'client';

const account = (workspaceId) => db.prepare('SELECT * FROM client_accounts WHERE workspace_id = ?').get(workspaceId) ?? null;

/** What the Boss sees about a client's login (never the password). */
export function clientLoginInfo(workspaceId) {
  const a = account(workspaceId);
  return a ? { username: a.username, created_at: a.created_at, last_login: a.last_login, on: !a.disabled } : null;
}

/**
 * Makes the client's login, or gives it a new password. The password is returned once, for the Boss
 * to pass on; only its hash is kept.
 */
export function createClientLogin(workspaceId) {
  const w = getWorkspace(workspaceId);
  if (!w) throw new ClientError('Workspace not found.');
  const password = newPassword();
  const salt = randomBytes(16).toString('hex');
  const a = account(workspaceId);
  if (a) {
    db.prepare('UPDATE client_accounts SET pass_hash = ?, pass_salt = ?, disabled = 0 WHERE id = ?').run(hash(password, salt), salt, a.id);
    return { username: a.username, password };
  }
  const base = slugName(w.lead.name);
  let username = base;
  for (let i = 2; db.prepare('SELECT 1 FROM client_accounts WHERE username = ?').get(username); i++) username = `${base}${i}`;
  db.prepare('INSERT INTO client_accounts(workspace_id, username, pass_hash, pass_salt, disabled, created_at) VALUES(?,?,?,?,0,?)').run(workspaceId, username, hash(password, salt), salt, nowIso());
  return { username, password };
}

export function setClientLogin(workspaceId, on) {
  if (!account(workspaceId)) throw new ClientError('This client has no login yet.');
  db.prepare('UPDATE client_accounts SET disabled = ? WHERE workspace_id = ?').run(on ? 0 : 1, workspaceId);
  return clientLoginInfo(workspaceId);
}

/** The account for this username and password, or null. Always does the same work, so timing reveals nothing. */
export function checkClient(username, password) {
  const a = db.prepare('SELECT * FROM client_accounts WHERE username = ?').get(String(username || '').trim().toLowerCase());
  const salt = a?.pass_salt || 'no-such-client-salt';
  const got = Buffer.from(hash(password, salt), 'hex');
  const want = Buffer.from(a?.pass_hash || '0'.repeat(64), 'hex');
  const ok = got.length === want.length && timingSafeEqual(got, want);
  if (!a || !ok || a.disabled) return null;
  db.prepare('UPDATE client_accounts SET last_login = ? WHERE id = ?').run(nowIso(), a.id);
  return { id: a.id, workspaceId: a.workspace_id };
}

/** The signed-in client's account, if it is still on. */
export function activeClient(accountId) {
  const a = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(accountId);
  return a && !a.disabled ? { id: a.id, workspaceId: a.workspace_id, username: a.username } : null;
}

// What each stage means, in the client's words.
const STAGE_TEXT = {
  Collecting: 'We are gathering what you want: your wishes, photos and menu.',
  'Plan ready': 'We have planned the sections of your site and are checking it before building.',
  Building: 'Your pages are being built now.',
  Review: 'A draft is ready. Have a look and tell us what to change.',
  'Final touch': 'We are finishing the last details.',
  Published: 'Your pages are online.',
};
const WHO = { mara: 'Mara (project manager)', andris: 'Andris (research)', elina: 'Elina (writing)', janis: 'Janis (client care)', liva: 'Liva (design)', arturs: 'Arturs (web developer)', rita: 'Rita (assistant)', oskars: 'Oskars (quality check)' };
const PAGES = { website: 'Website', landing: 'Landing page', menu: 'QR menu' };

/** Everything the client may see about their own project, and nothing more. */
export function clientProject(accountId) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const w = getWorkspace(me.workspaceId);
  const p = w.plan;
  return {
    business: w.lead.name,
    username: me.username,
    status: w.status,
    stages: STAGES,
    now: STAGE_TEXT[w.status] || '',
    making: Object.entries(w.deliverables).filter(([, v]) => v).map(([k]) => ({ website: 'Website', landing: 'Landing page', qrmenu: 'QR menu', ordering: 'Ordering from the menu' }[k])),
    plan: p ? { summary: p.summary, sections: p.order.filter((k) => !p.hidden.includes(k)).map((k) => p.custom.find((s) => s.id === k)?.title || w.sectionNames[k] || k), questions: p.questions || [] } : null,
    work: w.tasks.map((t) => ({ who: WHO[t.agent] || t.agent, what: t.title.replace(/ for .*$/, ''), status: t.status === 'Completed' ? 'Done' : t.status === 'Blocked' ? 'Waiting' : 'In progress' })),
    // Once online, the live pages replace the drafts.
    drafts: w.previews && w.status !== 'Published' ? Object.keys(PAGES).filter((k) => w.previews[k]).map((k) => ({ key: k, label: PAGES[k], url: `/client/preview/${k}` })) : [],
    live: w.publicUrls ? Object.entries(w.publicUrls).filter(([, u]) => u).map(([k, u]) => ({ label: PAGES[k], url: u })) : [],
    approvedAt: w.extra.clientApprovedAt || null,
    contact: contactOf(w),
    // Only messages meant for the client: theirs, and the team's answers to them.
    messages: w.messages.filter((m) => m.audience === 'client').map((m) => ({ who: m.who.startsWith('Client') ? 'You' : m.who === 'Boss' ? 'OpenSign AI' : m.who, text: m.text, at: m.at })),
  };
}

const KINDS = { suggestion: 'Suggestion', change: 'Change request', question: 'Question' };

/** The client writes to the team. It lands in the workspace, where Arturs uses it in the next plan. */
export function clientMessage(accountId, { kind = 'suggestion', section = '', text = '' }) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const t = String(text || '').trim().slice(0, 2000);
  if (t.length < 2) throw new ClientError('Write your message first.');
  const label = KINDS[kind] || KINDS.suggestion;
  const where = String(section || '').trim().slice(0, 80);
  say(me.workspaceId, 'Client', `${label}${where ? ` (${where})` : ''}: ${t}`, 'client');
  return clientProject(accountId);
}

/** The client is happy with the current draft. */
export function clientApprove(accountId) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const w = getWorkspace(me.workspaceId);
  if (!w.previews) throw new ClientError('There is no draft to approve yet.');
  db.prepare('UPDATE workspaces SET extra = ? WHERE id = ?').run(JSON.stringify({ ...w.extra, clientApprovedAt: nowIso() }), w.id);
  say(w.id, 'Client', 'Approved the current draft.', 'client');
  return clientProject(accountId);
}

/** The file of one of the client's own drafts, or null. */
export function clientDraftFile(accountId, which) {
  const me = activeClient(accountId);
  if (!me) return null;
  const w = getWorkspace(me.workspaceId);
  const path = w?.previews?.[which];
  if (!path || !['website', 'landing', 'menu'].includes(which)) return null;
  const m = /^\/sites\/([a-z0-9-]+)\/([a-z0-9.-]+\.html)$/.exec(path);
  return m ? join(SITES_DIR, m[1], m[2]) : null;
}

const DAY = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const LABEL = { email: 'email', phone: 'phone', address: 'address', hours: 'opening hours', website: 'website', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', whatsapp: 'WhatsApp' };

/** The contact details their site shows now: theirs if they gave them, else what we found. */
function contactOf(w) {
  let biz = {};
  try { biz = JSON.parse(getOutput(w.site_output_id)?.body || '{}').business || {}; } catch { /* no site yet */ }
  const mine = w.details.contact || {};
  const L = w.lead;
  const hoursText = mine.hours || biz.hoursText || L.hours || '';
  const week = parseHours(hoursText);
  const known = Boolean(week);
  return {
    email: mine.email || biz.email || '',
    phone: mine.phone || biz.phone || String(L.phone || '').split(/[;,]/)[0].trim(),
    address: mine.address || biz.address || L.address || '',
    website: mine.website || L.website || '',
    instagram: mine.instagram || L.instagram || '',
    facebook: mine.facebook || L.facebook || '',
    tiktok: mine.tiktok || '',
    whatsapp: mine.whatsapp || '',
    // Day by day, Monday first: [open, close], or null when closed; unknown days are left empty.
    hours: Object.fromEntries(DAY.map((d, i) => [d, known ? (week[(i + 1) % 7][0] || null) : undefined])),
    hoursKnown: known,
  };
}

/** The client corrects their contact details; the pages already made show them at once. */
export function clientUpdateDetails(accountId, body = {}) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const w = getWorkspace(me.workspaceId);
  const before = w.details.contact || {};
  let next;
  try { next = saveDetails(w.lead_id, { ...getDetails(w.lead_id), contact: { ...before, ...body } }).contact; } catch (e) { throw new ClientError(e.message); }
  const changed = Object.keys(LABEL).filter((k) => (before[k] || '') !== (next[k] || ''));
  if (!changed.length) return clientProject(accountId);
  const shown = refreshContact(w.id);
  say(w.id, 'Client', `Updated their details: ${changed.map((k) => LABEL[k]).join(', ')}.${shown ? ' Their pages show the new details.' : ''}`, 'client');
  return clientProject(accountId);
}
