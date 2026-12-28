// Client logins: the Boss gives a client their own login (their email and a password) for one workspace. Signed in,
// the client sees only that project (where it is, what the team is doing, the drafts) and can send
// suggestions, change requests and questions, or approve the draft. Nothing else in the agency is visible.

import { encrypt, readProfile } from '../security/crypto.js';
import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { db, nowIso } from '../db/index.js';
import { SITES_DIR } from '../employees/common.js';
import { getOutput } from '../db/records.js';
import { parseHours } from '../employees/facts.js';
import { getDetails, saveDetails } from '../employees/sitebuild.js';
import { STAGES, getWorkspace, refreshContact, say } from './workspaces.js';
import { baseUrl } from './packages.js';
import { AGENCY } from '../employees/watermark.js';
import { sendDirect } from './mailbox.js';
import { StudioError, liveState, requestChange, welcome } from './studio.js';
import { ContentError, addClientPhoto, contentOf, refresh as refreshPages, removeClientPhoto, saveMenu, saveTexts } from './clientcontent.js';
import { BookingError, bookingsForWorkspace, decideBooking, workspaceBooking } from './bookings.js';
import { PlanError, answerQuote, choosePlan, plansOf, requestQuote } from './plans.js';

export class ClientError extends Error {}

const hash = (password, salt) => scryptSync(String(password), salt, 32).toString('hex');
// No look-alike letters or digits (0/O, 1/l/I), so a password read out over the phone still works.
const ABC = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRSTUVWXYZ23456789';
const newPassword = () => Array.from({ length: 12 }, () => ABC[randomInt(ABC.length)]).join('');
const slugName = (s) => String(s || 'client').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 14) || 'client';

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;
const normEmail = (e) => String(e || '').trim().toLowerCase();
const firstEmail = (s) => normEmail(String(s || '').split(/[;,\s]/).find((x) => EMAIL.test(x)) || '');

const account = (workspaceId) => db.prepare('SELECT * FROM client_accounts WHERE workspace_id = ?').get(workspaceId) ?? null;

/** What the Boss sees about a client's login (never the password), with the profile they set up. */
export function clientLoginInfo(workspaceId) {
  const a = account(workspaceId);
  return a ? { email: a.email || '', username: a.username, created_at: a.created_at, last_login: a.last_login, on: !a.disabled, profile: profileOf(a) } : null;
}

// ---------- the client's profile ----------
export const ROLES_OF_CLIENT = ['Owner', 'Co-owner', 'Manager', 'Marketing', 'Staff', 'Other'];
export const CONTACT_WAYS = { email: 'Email', phone: 'Phone call', whatsapp: 'WhatsApp' };
export const LANGUAGES = ['English', 'Latvian', 'Russian'];
const profileOf = (a) => readProfile(a?.profile);

/** Their profile, checked: what is required, what must look right. Company and billing details are optional. */
export function cleanProfile(p = {}) {
  const one = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const fullName = one(p.fullName, 80);
  if (fullName.length < 2) throw new ClientError('Write your name.');
  const role = ROLES_OF_CLIENT.includes(p.role) ? p.role : 'Owner';
  const phone = one(p.phone, 30);
  if (phone && (!/^\+?[\d\s()./-]{6,}$/.test(phone) || phone.replace(/\D/g, '').length < 6)) throw new ClientError('Write the phone number with digits, for example +371 2000 0000.');
  const contactEmail = one(p.contactEmail, 120).toLowerCase();
  if (contactEmail && !EMAIL.test(contactEmail)) throw new ClientError('That email address does not look right.');
  const preferred = CONTACT_WAYS[p.preferred] ? p.preferred : 'email';
  if (preferred !== 'email' && !phone) throw new ClientError(`Add your phone number, so we can reach you by ${CONTACT_WAYS[preferred].toLowerCase()}.`);
  const language = LANGUAGES.includes(p.language) ? p.language : 'English';
  const c = p.company || {};
  const reg = one(c.regNumber, 30);
  if (reg && !/^[A-Za-z0-9 ./-]{3,30}$/.test(reg)) throw new ClientError('The registration number should be letters and digits, for example 40003000000.');
  const company = { legalName: one(c.legalName, 120), regNumber: reg, street: one(c.street, 120), city: one(c.city, 60), postcode: one(c.postcode, 15), country: one(c.country, 60) || 'Latvia' };
  return { fullName, role, phone, contactEmail, preferred, language, company, updatedAt: nowIso() };
}

/** The signed-in client's profile (null until they set it up), with the choices the form offers. */
export function clientProfile(accountId) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const a = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(me.id);
  return { profile: profileOf(a), loginEmail: a.email || '', roles: ROLES_OF_CLIENT, contactWays: CONTACT_WAYS, languages: LANGUAGES };
}

/** The client sets up or changes their profile. The team sees that they did. */
export function saveClientProfile(accountId, body = {}) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const a = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(me.id);
  const first = !profileOf(a);
  const p = cleanProfile(body);
  db.prepare('UPDATE client_accounts SET profile = ? WHERE id = ?').run(encrypt(JSON.stringify(p), 'client-profile'), me.id);
  say(me.workspaceId, 'Client', first ? `Set up their profile: ${p.fullName}, ${p.role.toLowerCase()}${p.company.legalName ? `, ${p.company.legalName}` : ''}.` : `Updated their profile (${p.fullName}).`, 'client');
  return clientProfile(accountId);
}

/** The email a client signs in with: checked, and not used by another client's login. */
function loginEmail(workspaceId, email) {
  const e = normEmail(email);
  if (!e) throw new ClientError('Write the email the client will sign in with.');
  if (!EMAIL.test(e) || e.length > 120) throw new ClientError('That email address does not look right.');
  const other = db.prepare('SELECT workspace_id FROM client_accounts WHERE email = ? AND workspace_id != ?').get(e, workspaceId);
  if (other) throw new ClientError('Another client already signs in with this email.');
  return e;
}

/** The email to suggest for a new login: the business's own, from its details or the map. */
export function suggestedLoginEmail(workspaceId) {
  const w = getWorkspace(workspaceId);
  return w ? firstEmail(w.details?.contact?.email) || firstEmail(w.lead.email) : '';
}

/** The Boss changes the email a client signs in with (the password stays). */
export function setClientEmail(workspaceId, email) {
  if (!account(workspaceId)) throw new ClientError('This client has no login yet.');
  db.prepare('UPDATE client_accounts SET email = ? WHERE workspace_id = ?').run(loginEmail(workspaceId, email), workspaceId);
  return clientLoginInfo(workspaceId);
}

/**
 * Makes the client's login, or gives it a new password. The password is returned once, for the Boss
 * to pass on; only its hash is kept.
 */
export function createClientLogin(workspaceId, email) {
  const w = getWorkspace(workspaceId);
  if (!w) throw new ClientError('Workspace not found.');
  const a = account(workspaceId);
  const mail = loginEmail(workspaceId, email || a?.email || suggestedLoginEmail(workspaceId));
  const password = newPassword();
  const salt = randomBytes(16).toString('hex');
  if (a) {
    db.prepare('UPDATE client_accounts SET pass_hash = ?, pass_salt = ?, email = ?, disabled = 0 WHERE id = ?').run(hash(password, salt), salt, mail, a.id);
    return { email: mail, username: a.username, password };
  }
  const base = slugName(w.lead.name);
  let username = base;
  for (let i = 2; db.prepare('SELECT 1 FROM client_accounts WHERE username = ?').get(username); i++) username = `${base}${i}`;
  db.prepare('INSERT INTO client_accounts(workspace_id, username, email, pass_hash, pass_salt, disabled, created_at) VALUES(?,?,?,?,?,0,?)').run(workspaceId, username, mail, hash(password, salt), salt, nowIso());
  return { email: mail, username, password };
}

export function setClientLogin(workspaceId, on) {
  if (!account(workspaceId)) throw new ClientError('This client has no login yet.');
  db.prepare('UPDATE client_accounts SET disabled = ? WHERE workspace_id = ?').run(on ? 0 : 1, workspaceId);
  return clientLoginInfo(workspaceId);
}

/** The account for this email (or older username) and password, or null. Always does the same work, so timing reveals nothing. */
export function checkClient(login, password) {
  const who = normEmail(login);
  const a = who.includes('@') ? db.prepare('SELECT * FROM client_accounts WHERE email = ?').get(who) : db.prepare('SELECT * FROM client_accounts WHERE username = ?').get(who);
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
  return a && !a.disabled ? { id: a.id, workspaceId: a.workspace_id, username: a.username, email: a.email || '' } : null;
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
  welcome(me.workspaceId);
  const w = getWorkspace(me.workspaceId);
  const p = w.plan;
  return {
    business: w.lead.name,
    username: me.username,
    signedInAs: me.email || me.username,
    // Their profile: set up once, shown again at every sign-in.
    profile: profileOf(db.prepare('SELECT profile FROM client_accounts WHERE id = ?').get(me.id)),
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
    // The live studio: the change Arturs is making now, or the last one.
    studio: liveState(w.id),
    canChangeLive: Boolean(w.previews?.website) && w.status !== 'Published',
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
  const m = /^\/sites\/([a-z0-9-]+)\/([a-z0-9.-]+\.html)?$/.exec(path);
  return m ? join(SITES_DIR, m[1], m[2] || 'index.html') : null;
}

const DAY = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const LABEL = { email: 'email', phone: 'phone', address: 'address', hours: 'opening hours', website: 'website', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', whatsapp: 'WhatsApp' };

/** The contact details their site shows now: theirs if they gave them, else what we found. */
function contactOf(w) {
  let biz = {};
  try { biz = JSON.parse(getOutput(w.site_output_id)?.body || '{}').business || {}; } catch { /* no site yet */ }
  const mine = w.details.contact || {};
  const off = new Set(mine.hidden || []);
  const L = w.lead;
  const hoursText = mine.hours || biz.hoursText || L.hours || '';
  const week = parseHours(hoursText);
  const known = Boolean(week);
  const shown = {
    email: mine.email || biz.email || '',
    phone: mine.phone || biz.phone || String(L.phone || '').split(/[;,]/)[0].trim(),
    address: mine.address || biz.address || L.address || '',
    website: mine.website || L.website || '',
    instagram: mine.instagram || L.instagram || '',
    facebook: mine.facebook || L.facebook || '',
    tiktok: mine.tiktok || '',
    whatsapp: mine.whatsapp || '',
  };
  // A detail the client removed shows as empty: it is not on their site.
  for (const k of off) if (k in shown) shown[k] = '';
  return {
    ...shown,
    // Day by day, Monday first: [open, close], or null when closed; unknown days are left empty.
    hours: Object.fromEntries(DAY.map((d, i) => [d, known ? (week[(i + 1) % 7][0] || null) : undefined])),
    hoursKnown: known,
    showHours: !off.has('hours'),
    removed: [...off].filter((k) => k !== 'hours'),
  };
}

/**
 * The client corrects, adds or removes their contact details; the pages already made show it at once.
 * An emptied box takes that detail off the site (even one we found on the map); showHours: false hides the hours.
 */
export function clientUpdateDetails(accountId, body = {}) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const w = getWorkspace(me.workspaceId);
  const before = w.details.contact || {};
  const now = contactOf(w);
  const off = new Set(before.hidden || []);
  const given = {};
  for (const k of Object.keys(LABEL)) {
    if (k === 'hours' || !(k in body)) continue;
    const v = String(body[k] ?? '').trim();
    if (v) { given[k] = v; off.delete(k); } else if (now[k] || before[k]) { given[k] = ''; off.add(k); }
  }
  if ('hours' in body) given.hours = body.hours;
  if (body.showHours === false) off.add('hours');
  else if (body.showHours === true) off.delete('hours');
  let next;
  try { next = saveDetails(w.lead_id, { ...getDetails(w.lead_id), contact: { ...before, ...given, hidden: [...off] } }).contact; } catch (e) { throw new ClientError(e.message); }
  const was = new Set(before.hidden || []), is = new Set(next.hidden || []);
  const removed = [...is].filter((k) => !was.has(k));
  const changed = Object.keys(LABEL).filter((k) => !removed.includes(k) && ((before[k] || '') !== (next[k] || '') || (was.has(k) && !is.has(k))));
  if (!changed.length && !removed.length) return clientProject(accountId);
  const shown = refreshContact(w.id);
  const said = [changed.length ? `updated ${changed.map((k) => LABEL[k]).join(', ')}` : '', removed.length ? `removed ${removed.map((k) => LABEL[k]).join(', ')} from their site` : ''].filter(Boolean).join('; ');
  say(w.id, 'Client', `Changed their details: ${said}.${shown ? ' Their pages show it now.' : ''}`, 'client');
  return clientProject(accountId);
}

/** The email that gives a client their login. */
export function loginEmailText(business, { email, password }) {
  const a = AGENCY();
  return {
    subject: `Your project page at ${a.name}`,
    text: `Hello ${business},

Your project with ${a.name} now has its own page. Sign in to see how the work is going, open your draft website, update your contact details and send us your suggestions.

Address: ${baseUrl()}/client
Email: ${email}
Password: ${password}

Please keep the password to yourself. If you lose it, reply to this email and we will make you a new one.

${a.name}
${a.email}`,
  };
}

/** Emails the client their login (the password exists only now). Returns { to, test }, or throws why not. */
export async function emailClientLogin(workspaceId, creds) {
  const w = getWorkspace(workspaceId);
  if (!w) throw new ClientError('Workspace not found.');
  if (/^https?:\/\/(localhost|127\.|\[::1\])/i.test(baseUrl())) throw new ClientError('The sign-in address only works on this PC. Make the login on the hosted agency, or copy it and send it yourself.');
  const { subject, text } = loginEmailText(w.lead.name, creds);
  let r;
  try { r = await sendDirect({ to: creds.email, subject, text }); } catch (e) { throw new ClientError(e.message); }
  say(workspaceId, 'Mara', r.held ? `Demo mode: the login email to ${creds.email} was held, not sent.` : r.test ? `Emailed the client login, in test mode: it went to your inbox, not to ${creds.email}.` : `Emailed the client login to ${r.to}.`);
  return r;
}

/** The client asks Arturs for a change to their draft, made while they watch. */
export function clientLiveChange(accountId, text) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  try { requestChange(me.workspaceId, text); } catch (e) { if (e instanceof StudioError) throw new ClientError(e.message); throw e; }
  return clientProject(accountId);
}

/** How the change is going (asked every few seconds while Arturs works). */
export function clientLive(accountId) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  return { live: liveState(me.workspaceId) };
}

/** The "My business" dashboard: their name and words, menu and photos, for their own workspace only. */
function mine(accountId, fn) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  try { return fn(me.workspaceId); } catch (e) { if (e instanceof ContentError) throw new ClientError(e.message); throw e; }
}
export const clientContent = (accountId) => mine(accountId, (id) => contentOf(id));
export const clientSaveTexts = (accountId, body) => mine(accountId, (id) => saveTexts(id, body));
export const clientSaveMenu = (accountId, menu) => mine(accountId, (id) => saveMenu(id, menu));
export const clientAddPhoto = (accountId, body) => mine(accountId, (id) => addClientPhoto(id, body));
export const clientRemovePhoto = (accountId, photoId) => mine(accountId, (id) => removeClientPhoto(id, photoId));

// ---------- the client's bookings ----------
/** Their bookings (upcoming and the last 30 days) and their booking settings. */
export const clientBookings = (accountId) => mine(accountId, (id) => bookingsForWorkspace(id));

/** They confirm, decline or cancel one of their own bookings; the guest is emailed. */
export async function clientDecideBooking(accountId, bookingId, action, note) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const b = workspaceBooking(me.workspaceId, bookingId);
  if (!b) throw new ClientError('That booking is not one of yours.');
  try { await decideBooking(b, action, note, 'restaurant'); } catch (e) { if (e instanceof BookingError) throw new ClientError(e.message); throw e; }
  return bookingsForWorkspace(me.workspaceId);
}

/** Their booking settings: where requests go, auto-confirm, tables per time, largest group, notice, how long kept. */
export function clientSaveBookingSettings(accountId, body = {}) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const w = getWorkspace(me.workspaceId);
  try { saveDetails(w.lead_id, { ...getDetails(w.lead_id), bookings: body }); } catch (e) { throw new ClientError(e.message); }
  refreshPages(w.id);
  say(w.id, 'Client', 'Changed their booking settings.', 'client');
  return bookingsForWorkspace(w.id);
}

/** The client changes their own password: the current one first, then a new one of at least 10 characters. */
/** True when the password is this client's current one (asked again before turning two-step login off). */
export function clientPasswordIs(accountId, password) {
  const a = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(accountId);
  if (!a) return false;
  const got = Buffer.from(hash(String(password || ''), a.pass_salt), 'hex');
  const want = Buffer.from(a.pass_hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

export function changeClientPassword(accountId, current, next) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  const a = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(me.id);
  const got = Buffer.from(hash(String(current || ''), a.pass_salt), 'hex');
  const want = Buffer.from(a.pass_hash, 'hex');
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new ClientError('Your current password is not right.');
  const pw = String(next || '');
  if (pw.length < 10) throw new ClientError('Make the new password at least 10 characters long.');
  if (pw.length > 200) throw new ClientError('That password is too long.');
  if (pw === String(current)) throw new ClientError('Choose a password different from the current one.');
  if (pw.toLowerCase().includes(String(a.email || '').split('@')[0].toLowerCase()) && String(a.email || '').split('@')[0].length >= 4) throw new ClientError('Choose a password that does not contain your email name.');
  const salt = randomBytes(16).toString('hex');
  db.prepare('UPDATE client_accounts SET pass_hash = ?, pass_salt = ? WHERE id = ?').run(hash(pw, salt), salt, a.id);
  say(me.workspaceId, 'Client', 'Changed their password.');
  return { ok: true };
}

// ---------- plans and payment ----------
function myPlans(accountId, fn) {
  const me = activeClient(accountId);
  if (!me) throw new ClientError('Please sign in again.');
  try { return fn(me.workspaceId); } catch (e) { if (e instanceof PlanError) throw new ClientError(e.message); throw e; }
}
export const clientPlans = (accountId) => myPlans(accountId, (id) => plansOf(id));
export const clientChoosePlan = (accountId, planId) => myPlans(accountId, (id) => choosePlan(id, planId));
export const clientRequestQuote = (accountId, body) => myPlans(accountId, (id) => requestQuote(id, body));
export const clientAnswerQuote = (accountId, quoteId, accept) => myPlans(accountId, (id) => answerQuote(id, quoteId, accept));
