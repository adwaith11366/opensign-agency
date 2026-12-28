// Demo mode and the guest login. While demo mode is on, nothing leaves the agency for a business or a guest:
// every email (approved emails, client logins, booking emails) is held and logged as "held: demo mode", and
// everything else works as usual, so the agency can be shown working fully. It is on until the Boss turns it
// off in Settings (DEMO_MODE=on in the environment keeps it on whatever the setting says).
// The guest login (for a professor or a visitor) opens the whole Command Center, but only while demo mode is
// on, and never the switches that matter: demo mode itself, logins, Start fresh, resets or deleting.

import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { db, getSetting, nowIso, setSetting } from '../db/index.js';

// DEMO_MODE=on keeps it on and DEMO_MODE=off keeps it off (for tests); otherwise the Boss's switch, on by default.
export const isDemoMode = () => (process.env.DEMO_MODE === 'on' ? true : process.env.DEMO_MODE === 'off' ? false : getSetting('demo_mode', 'on') !== 'off');
export const demoForced = () => process.env.DEMO_MODE === 'on';
export function setDemoMode(on) {
  if (!on && demoForced()) throw new Error('Demo mode is kept on by DEMO_MODE=on on the server.');
  setSetting('demo_mode', on ? 'on' : 'off');
  return isDemoMode();
}

/** Writes down an email that demo mode held back (who and what, not the text), for the Boss to see. */
export function logHeld({ kind = 'email', to = '', subject = '', ref = null }) {
  db.exec(`CREATE TABLE IF NOT EXISTS email_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, to_addr TEXT NOT NULL, subject TEXT NOT NULL,
    provider TEXT, status TEXT NOT NULL, error TEXT, ref TEXT, created_at TEXT NOT NULL)`);
  db.prepare('INSERT INTO email_log(kind, to_addr, subject, provider, status, error, ref, created_at) VALUES(?,?,?,?,?,?,?,?)').run(kind, String(to).slice(0, 200), String(subject).slice(0, 200), 'demo', 'held-demo', null, ref, nowIso());
}

/** The emails demo mode held back, newest first. */
export const heldEmails = (limit = 200) => {
  try { return db.prepare("SELECT kind, to_addr, subject, ref, created_at FROM email_log WHERE status = 'held-demo' ORDER BY id DESC LIMIT ?").all(limit); } catch { return []; }
};

// ---------- the guest login ----------
const ABC = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRSTUVWXYZ23456789';
const hash = (password, salt) => scryptSync(String(password), salt, 32).toString('hex');
const guest = () => { try { return JSON.parse(getSetting('guest_login', 'null')); } catch { return null; } };
const save = (g) => setSetting('guest_login', JSON.stringify(g));

/** What the Boss sees about the guest login (never the password). */
export function guestInfo() {
  const g = guest();
  return g ? { username: g.username, on: Boolean(g.on), created_at: g.created_at, last_login: g.last_login || null } : null;
}

/** Makes the guest login, or gives it a new password. The password is shown once. */
export function createGuestLogin() {
  const g = guest();
  const password = Array.from({ length: 12 }, () => ABC[randomInt(ABC.length)]).join('');
  const salt = randomBytes(16).toString('hex');
  const username = g?.username || `guest-${Array.from({ length: 4 }, () => ABC[randomInt(26)]).join('').toLowerCase()}`;
  save({ username, salt, hash: hash(password, salt), on: true, created_at: g?.created_at || nowIso(), last_login: g?.last_login || null });
  return { username, password };
}

export function setGuestLogin(on) {
  const g = guest();
  if (!g) throw new Error('There is no guest login yet.');
  save({ ...g, on: Boolean(on) });
  return guestInfo();
}

/** True for the guest's username and password, while the guest login is on and demo mode is on. */
export function checkGuest(username, password) {
  const g = guest();
  const salt = g?.salt || 'no-guest-salt';
  const got = Buffer.from(hash(password, salt), 'hex');
  const want = Buffer.from(g?.hash || '0'.repeat(64), 'hex');
  const ok = got.length === want.length && timingSafeEqual(got, want) && String(username || '').trim().toLowerCase() === g?.username;
  if (!ok || !g.on || !isDemoMode()) return false;
  save({ ...g, last_login: nowIso() });
  return true;
}

/** A guest session still counts only while the guest login and demo mode are both on. */
export const guestAllowed = () => Boolean(guest()?.on) && isDemoMode();

/** What a guest may not do: the switches that matter, and anything that deletes. */
export function guestBlocked(method, path) {
  if (method === 'DELETE') return true;
  if (method === 'GET' || method === 'HEAD') return false;
  return [
    /^\/api\/settings$/, /^\/api\/demo-mode$/, /^\/api\/guest-login$/, /^\/api\/fresh$/,
    /^\/api\/workspaces\/\d+\/reset$/, /^\/api\/workspaces\/\d+\/client-login$/,
  ].some((re) => re.test(path));
}

/** Addresses on the reserved top-level test domains (RFC 2606: .example, .invalid, .test, .localhost): never emailed. */
export const reservedAddress = (to) => /@([a-z0-9-]+\.)+(example|invalid|test|localhost)$/i.test(String(to || '').trim());
