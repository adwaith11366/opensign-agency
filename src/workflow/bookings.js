// Bookings for client sites. A guest asks for a table (on the site's form, its chatbot or Rita's chat); the
// request is checked against the opening hours and the restaurant's rules, saved, and the restaurant gets an
// email with Confirm and Decline. The guest hears at once that the request arrived, and again when the
// restaurant decides; they can cancel with their own link. Old bookings are deleted after the restaurant's
// keep period (GDPR: guests' names and numbers are kept no longer than needed).
// These emails go out automatically: they are the restaurant's, not the agency's sales or delivery emails.

import { readProfile } from '../security/crypto.js';
import { randomBytes } from 'node:crypto';
import { db, nowIso } from '../db/index.js';
import { getLead } from '../db/records.js';
import { profileFor } from '../employees/cinematic.js';
import { getDetails } from '../employees/sitebuild.js';
import { sendEmail } from '../bridges/mailer.js';
import { baseUrl } from './packages.js';

export class BookingError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const TZ = process.env.AGENCY_TIMEZONE || 'Europe/Riga';
const DAYS_AHEAD = 60;
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;
export const DEFAULTS = { enabled: true, autoConfirm: false, notifyEmail: '', maxPerSlot: 0, maxGuests: null, minNoticeHours: 2, keepDays: 180 };
const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const token = () => randomBytes(16).toString('hex');
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ---------- time in the restaurant's town ----------
const parts = (d = new Date()) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((p) => [p.type, p.value]));
export const today = (d = new Date()) => { const p = parts(d); return `${p.year}-${p.month}-${p.day}`; };
const nowMinutes = (d = new Date()) => { const p = parts(d); return Number(p.hour) * 60 + Number(p.minute); };
const addDays = (date, n) => { const t = new Date(`${date}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const niceDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

// ---------- the site and its rules ----------
/** The live site for this address, with its business and settings, or null. */
export function siteFor(slug) {
  if (!/^[a-z0-9-]+$/.test(String(slug || ''))) return null;
  const o = db.prepare("SELECT * FROM outputs WHERE kind = 'site' AND client_slug = ? AND status IN ('approved','published') ORDER BY id DESC LIMIT 1").get(slug);
  const spec = parse(o?.body, null);
  if (!o || !spec?.business) return null;
  const lead = o.lead_id ? getLead(o.lead_id) : null;
  const settings = { ...DEFAULTS, ...(lead ? getDetails(lead.id).bookings || {} : {}) };
  const prof = profileFor(spec.business.category);
  const rules = { slotMinutes: prof.guests ? 30 : 60, lastBeforeClose: 60, maxGuests: settings.maxGuests || (prof.guests ? 10 : 1) };
  return { o, spec, lead, settings, rules, slug };
}

/** The times a guest can book on a date, as the site's form shows them (opening hours, notice, last booking). */
export function slotsFor(site, date, now = new Date()) {
  const h = site.spec.business.hours?.[weekday(date)] ?? site.spec.business.hours?.[String(weekday(date))];
  if (!h?.open || !h?.close) return [];
  let start = toMin(h.open);
  const end = toMin(h.close) - site.rules.lastBeforeClose;
  if (date === today(now)) {
    const soonest = nowMinutes(now) + Math.max(30, site.settings.minNoticeHours * 60);
    while (start < soonest) start += site.rules.slotMinutes;
  }
  const out = [];
  for (let m = start; m <= end; m += site.rules.slotMinutes) out.push(fromMin(m));
  return out;
}

const taken = (slug, date, time) => db.prepare("SELECT COUNT(*) n FROM bookings WHERE client_slug = ? AND date = ? AND time = ? AND status IN ('waiting','confirmed')").get(slug, date, time).n;

/** Who at the restaurant hears about bookings: their setting, else their profile, login or business email. */
export function restaurantAddress(site) {
  if (site.settings.notifyEmail) return site.settings.notifyEmail;
  const w = site.lead ? db.prepare('SELECT id FROM workspaces WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(site.lead.id) : null;
  const a = w ? db.prepare('SELECT email, profile FROM client_accounts WHERE workspace_id = ? AND disabled = 0').get(w.id) : null;
  const mine = readProfile(a?.profile)?.contactEmail || a?.email;
  if (mine) return mine;
  const own = String(site.lead?.email || '').split(/[;,\s]/)[0].trim();
  return EMAIL.test(own) ? own : null;
}

// ---------- a guest books ----------
/**
 * A booking request. input: { name, email, phone, date 'YYYY-MM-DD', time 'HH:MM', guests, notes }.
 * Returns { ref, status, guestToken }. Throws BookingError with a message for the guest.
 */
export function createBooking(slug, input = {}, source = 'form', now = new Date()) {
  const site = siteFor(slug);
  if (!site) throw new BookingError('This site does not take bookings.', 404);
  if (site.spec.demo) throw new BookingError('This is a demo site, so bookings here are not sent.', 409);
  if (!site.settings.enabled) throw new BookingError(`${site.spec.business.name} is not taking bookings online right now. Please call ${site.spec.business.phone || 'them'}.`, 409);
  const name = clip(input.name, 80);
  const email = clip(input.email, 120).toLowerCase();
  const phone = clip(input.phone, 30);
  const date = clip(input.date, 10);
  const time = clip(input.time, 5);
  const guests = Math.round(Number(input.guests ?? 1));
  const notes = clip(input.notes, 500);
  if (name.length < 2) throw new BookingError('Add the name for the booking.');
  if (!EMAIL.test(email)) throw new BookingError("That email address doesn't look right.");
  if (phone.replace(/\D/g, '').length < 6) throw new BookingError('Add a phone number we can call.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`))) throw new BookingError('Pick a date.');
  if (date < today(now)) throw new BookingError('That date has already passed.');
  if (date > addDays(today(now), DAYS_AHEAD)) throw new BookingError(`Bookings open ${DAYS_AHEAD} days ahead. Pick an earlier date.`);
  if (!/^\d{2}:\d{2}$/.test(time) || !slotsFor(site, date, now).includes(time)) throw new BookingError("That time isn't available. Pick another.");
  if (!(guests >= 1 && guests <= site.rules.maxGuests)) throw new BookingError(`We take bookings for 1 to ${site.rules.maxGuests} ${site.rules.maxGuests === 1 ? 'person' : 'guests'}. For more, please call ${site.spec.business.phone || 'us'}.`);
  // The same guest pressing twice gets the same booking back.
  const same = db.prepare("SELECT ref, status, guest_token FROM bookings WHERE client_slug = ? AND email = ? AND date = ? AND time = ? AND status IN ('waiting','confirmed')").get(slug, email, date, time);
  if (same) return { ref: same.ref, status: same.status, guestToken: same.guest_token, repeat: true };
  if (site.settings.maxPerSlot && taken(slug, date, time) >= site.settings.maxPerSlot) throw new BookingError('That time is fully booked. Pick another.', 409);
  const ref = `${(site.spec.business.name || 'B').normalize('NFKD').replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase().padEnd(2, 'X')}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const status = site.settings.autoConfirm ? 'confirmed' : 'waiting';
  const b = { client_slug: slug, name, email, phone, date, time, guests, message: notes || null, source, status, ref, token: token(), guest_token: token() };
  db.prepare(`INSERT INTO bookings(client_slug, name, contact, when_text, party_size, message, source, created_at, email, phone, date, time, guests, status, ref, token, guest_token, decided_at, decided_by)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(slug, name, `${email} / ${phone}`, `${date} ${time}`, String(guests), b.message, source, nowIso(), email, phone, date, time, guests, status, ref, b.token, b.guest_token, status === 'confirmed' ? nowIso() : null, status === 'confirmed' ? 'automatic' : null);
  // The emails go after the answer; a failure is noted on the booking for the Boss and the restaurant.
  queueMicrotask(() => notifyNew(site, b).catch(() => {}));
  return { ref, status, guestToken: b.guest_token };
}

const describe = (b) => `${b.guests} ${b.guests === 1 ? 'guest' : 'guests'} on ${niceDate(b.date)} at ${b.time}`;
const noteError = (ref, err) => db.prepare('UPDATE bookings SET notify_error = ? WHERE ref = ?').run(String(err.message || err).slice(0, 300), ref);

async function notifyNew(site, b) {
  const biz = site.spec.business.name;
  const to = restaurantAddress(site);
  const base = baseUrl();
  if (to) {
    await sendEmail({
      to, kind: 'booking-request', ref: b.ref, replyTo: b.email,
      subject: `${b.status === 'confirmed' ? 'New booking' : 'New booking request'}: ${describe(b)}`,
      text: `${b.name} ${b.status === 'confirmed' ? 'has booked' : 'would like to book'} ${site.rules.maxGuests > 1 ? `a table for ${b.guests}` : 'a visit'} on ${niceDate(b.date)} at ${b.time}.\n\nPhone: ${b.phone}\nEmail: ${b.email}${b.message ? `\nNote: ${b.message}` : ''}\n\n${b.status === 'confirmed'
        ? `It was confirmed automatically. If you need to cancel it:\n${base}/b/${b.token}`
        : `Confirm or decline it here (one click, no sign-in):\n${base}/b/${b.token}\n\nThe guest is waiting for your answer.`}\n\nAll your bookings: ${base}/client\nReference: ${b.ref}`,
    }).catch((err) => noteError(b.ref, err));
  } else noteError(b.ref, 'no email for this restaurant: add one in its booking settings');
  await sendEmail({
    to: b.email, toName: b.name, kind: b.status === 'confirmed' ? 'booking-confirmed' : 'booking-received', ref: b.ref,
    subject: b.status === 'confirmed' ? `Your booking is confirmed: ${biz}, ${niceDate(b.date)} at ${b.time}` : `We have your booking request: ${biz}`,
    text: guestText(site, b, b.status === 'confirmed' ? 'confirmed' : 'received'),
  }).catch((err) => noteError(b.ref, err));
}

function guestText(site, b, what, note = '') {
  const biz = site.spec.business;
  const first = b.name.split(' ')[0];
  const cancel = `If your plans change, cancel here:\n${baseUrl()}/g/${b.guest_token}`;
  const where = [biz.address, biz.phone].filter(Boolean).join('\n');
  const said = note ? `\n\nA note from ${biz.name}: ${note}` : '';
  if (what === 'received') return `Thank you, ${first}. ${biz.name} has your request for ${describe(b)}.\n\nYou will get another email as soon as they confirm it.\n\n${cancel}\n\nReference: ${b.ref}`;
  if (what === 'confirmed') return `Good news, ${first}: your booking at ${biz.name} is confirmed, ${describe(b)}.${said}\n\n${where}\n\n${cancel}\n\nReference: ${b.ref}`;
  if (what === 'declined') return `Sorry, ${first}: ${biz.name} cannot take your booking for ${describe(b)}.${said}\n\nYou are welcome to pick another time on their website.\n\nReference: ${b.ref}`;
  return `Your booking at ${biz.name} for ${describe(b)} is cancelled, as you asked.${said}\n\nReference: ${b.ref}`;
}

// ---------- the restaurant decides, the guest cancels ----------
const byToken = (t) => (/^[0-9a-f]{32}$/.test(String(t)) ? db.prepare('SELECT * FROM bookings WHERE token = ?').get(t) : null);
const byGuestToken = (t) => (/^[0-9a-f]{32}$/.test(String(t)) ? db.prepare('SELECT * FROM bookings WHERE guest_token = ?').get(t) : null);
export const bookingForRestaurant = (t) => byToken(t) ?? null;
export const bookingForGuest = (t) => byGuestToken(t) ?? null;

/**
 * The restaurant (or the Boss) confirms, declines or cancels a booking. note: a line for the guest.
 * Confirm only from waiting; decline from waiting; cancel from confirmed.
 */
export async function decideBooking(b, action, note = '', by = 'restaurant') {
  if (!b) throw new BookingError('Booking not found.', 404);
  const next = { confirm: 'confirmed', decline: 'declined', cancel: 'cancelled' }[action];
  if (!next) throw new BookingError('Choose confirm, decline or cancel.');
  const allowed = { confirmed: ['waiting'], declined: ['waiting'], cancelled: ['waiting', 'confirmed'] }[next];
  if (b.status === next) return b;
  if (!allowed.includes(b.status)) throw new BookingError(`This booking is already ${b.status}.`, 409);
  const line = clip(note, 300);
  db.prepare('UPDATE bookings SET status = ?, decided_at = ?, decided_by = ?, note = ? WHERE id = ?').run(next, nowIso(), by, line || null, b.id);
  const fresh = db.prepare('SELECT * FROM bookings WHERE id = ?').get(b.id);
  const site = siteFor(b.client_slug);
  if (site && fresh.email) {
    const what = next === 'confirmed' ? 'confirmed' : next === 'declined' ? 'declined' : 'cancelled-by-restaurant';
    await sendEmail({
      to: fresh.email, toName: fresh.name, kind: `booking-${next}`, ref: fresh.ref,
      subject: next === 'confirmed' ? `Your booking is confirmed: ${site.spec.business.name}, ${niceDate(fresh.date)} at ${fresh.time}` : `About your booking at ${site.spec.business.name}`,
      text: what === 'cancelled-by-restaurant' ? `Sorry, ${fresh.name.split(' ')[0]}: ${site.spec.business.name} had to cancel your booking for ${describe(fresh)}.${line ? `\n\nA note from them: ${line}` : ''}\n\nReference: ${fresh.ref}` : guestText(site, fresh, what, line),
    }).catch((err) => noteError(fresh.ref, err));
  }
  return fresh;
}

/** The guest cancels with their own link (a booking still to come). The restaurant is told. */
export async function guestCancel(b) {
  if (!b) throw new BookingError('Booking not found.', 404);
  if (b.status === 'cancelled') return b;
  if (!['waiting', 'confirmed'].includes(b.status)) throw new BookingError(`This booking is already ${b.status}.`, 409);
  if (b.date < today()) throw new BookingError('This booking has already passed.', 409);
  db.prepare("UPDATE bookings SET status = 'cancelled', decided_at = ?, decided_by = 'guest' WHERE id = ?").run(nowIso(), b.id);
  const fresh = db.prepare('SELECT * FROM bookings WHERE id = ?').get(b.id);
  const site = siteFor(b.client_slug);
  const to = site ? restaurantAddress(site) : null;
  if (to) await sendEmail({ to, kind: 'booking-cancelled', ref: fresh.ref, subject: `Cancelled: ${describe(fresh)}`, text: `${fresh.name} cancelled their booking for ${describe(fresh)}.\n\nReference: ${fresh.ref}` }).catch((err) => noteError(fresh.ref, err));
  if (site && fresh.email) await sendEmail({ to: fresh.email, toName: fresh.name, kind: 'booking-cancelled', ref: fresh.ref, subject: `Your booking is cancelled: ${site.spec.business.name}`, text: guestText(site, fresh, 'cancelled') }).catch(() => {});
  return fresh;
}

// ---------- lists ----------
const PUBLIC = ['id', 'ref', 'name', 'email', 'phone', 'date', 'time', 'guests', 'message', 'source', 'status', 'note', 'decided_by', 'created_at', 'notify_error', 'client_slug', 'contact', 'when_text', 'party_size'];
const shape = (b) => Object.fromEntries(PUBLIC.map((k) => [k, b[k] ?? null]));

/** A workspace's bookings: upcoming (soonest first) and the last 30 days, with its settings. */
export function bookingsForWorkspace(workspaceId) {
  const w = db.prepare('SELECT lead_id, extra FROM workspaces WHERE id = ?').get(workspaceId);
  if (!w) throw new BookingError('Workspace not found.', 404);
  const slugs = [...new Set([parse(w.extra, {}).slug, ...db.prepare("SELECT DISTINCT client_slug FROM outputs WHERE kind = 'site' AND lead_id = ? AND client_slug IS NOT NULL").all(w.lead_id).map((r) => r.client_slug)].filter(Boolean))];
  const S = slugs.length ? slugs : ['\u0000none'];
  const rows = db.prepare(`SELECT * FROM bookings WHERE client_slug IN (${S.map(() => '?').join(',')}) AND (date IS NULL OR date >= ?) ORDER BY date, time, id`).all(...S, addDays(today(), -30)).map(shape);
  const t = today();
  const site = slugs.map(siteFor).find(Boolean);
  return {
    upcoming: rows.filter((b) => !b.date || b.date >= t),
    past: rows.filter((b) => b.date && b.date < t).reverse(),
    settings: { ...DEFAULTS, ...(getDetails(w.lead_id).bookings || {}) },
    notifyTo: site ? restaurantAddress(site) : null,
    live: Boolean(site && !site.spec.demo),
    maxGuestsDefault: site?.rules.maxGuests || 10,
  };
}

/** One booking of this workspace by id, or null (a client never reaches another business's bookings). */
export function workspaceBooking(workspaceId, id) {
  const all = bookingsForWorkspace(workspaceId);
  const b = [...all.upcoming, ...all.past].find((x) => x.id === Number(id));
  return b ? db.prepare('SELECT * FROM bookings WHERE id = ?').get(b.id) : null;
}

export const listAllBookings = () => db.prepare('SELECT * FROM bookings ORDER BY COALESCE(date, substr(created_at, 1, 10)) DESC, time DESC, id DESC LIMIT 500').all().map(shape);
export const bookingById = (id) => db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(id)) ?? null;

// ---------- GDPR: keep bookings no longer than needed ----------
/** Deletes bookings older than each restaurant's keep period (default 180 days after the date). */
export function purgeOldBookings(now = new Date()) {
  let n = 0;
  const t = today(now);
  for (const { client_slug: slug } of db.prepare('SELECT DISTINCT client_slug FROM bookings').all()) {
    const site = siteFor(slug);
    const keep = site?.settings.keepDays || DEFAULTS.keepDays;
    const cut = addDays(t, -keep);
    n += Number(db.prepare('DELETE FROM bookings WHERE client_slug = ? AND ((date IS NOT NULL AND date < ?) OR (date IS NULL AND substr(created_at, 1, 10) < ?))').run(slug, cut, cut).changes);
  }
  return n;
}
