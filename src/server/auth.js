// Boss-only login: one username and password from .env, a signed session cookie.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { guestAllowed } from '../workflow/demo.js';

const COOKIE = 'os_session';
// Sessions end after 12 hours (sign in again).
const MAX_AGE_S = 12 * 3600;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('SESSION_SECRET must be set in .env (at least 16 characters).');
  return s;
}

const sign = (payload) => createHmac('sha256', secret()).update(payload).digest('base64url');

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * The owner signs in with their own email (BOSS_EMAIL) once it is set; until then with BOSS_USERNAME.
 * Only the owner can turn demo mode off and start the agency live.
 */
export function checkCredentials(username, password) {
  const email = String(process.env.BOSS_EMAIL || '').trim().toLowerCase();
  const u = email || process.env.BOSS_USERNAME;
  const p = process.env.BOSS_PASSWORD;
  if (!u || !p) throw new Error('BOSS_EMAIL (or BOSS_USERNAME) and BOSS_PASSWORD must be set in .env.');
  if (email) username = String(username || '').trim().toLowerCase();
  // Evaluate both so timing doesn't reveal which one was wrong.
  const okU = safeEqual(username, u);
  const okP = safeEqual(password, p);
  return okU && okP;
}

/** role: 'boss', or 'guest' for the guest login (which works only while demo mode is on). */
export function issueCookie(res, username, https = false, role = 'boss') {
  const payload = Buffer.from(JSON.stringify({ u: username, r: role, exp: Date.now() + MAX_AGE_S * 1000 })).toString('base64url');
  const token = `${payload}.${sign(payload)}`;
  const secure = https ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_S}${secure}`);
}

export function clearCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

export function sessionUser(req) {
  return session(req)?.u ?? null;
}

/** 'boss', 'guest' or null. */
export function sessionRole(req) {
  return session(req)?.r ?? null;
}

function session(req) {
  const raw = (req.headers.cookie || '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split('.');
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!(data.exp > Date.now())) return null;
    const r = data.r === 'guest' ? 'guest' : 'boss';
    // A guest session ends as soon as the guest login or demo mode is turned off.
    if (r === 'guest' && !guestAllowed()) return null;
    return { u: data.u, r };
  } catch {
    return null;
  }
}

// Client logins have their own cookie, signed differently, so it can never open the Boss's pages.
const CLIENT_COOKIE = 'os_client';
const CLIENT_MAX_AGE_S = 3 * 24 * 3600;
const signClient = (payload) => sign(`client:${payload}`);

/** agency: opened from the agency's workspace page ("Open as the client"), not by the client's own sign-in. */
export function issueClientCookie(res, accountId, https = false, agency = false) {
  const payload = Buffer.from(JSON.stringify({ c: accountId, ...(agency ? { a: 1 } : {}), exp: Date.now() + CLIENT_MAX_AGE_S * 1000 })).toString('base64url');
  res.setHeader('Set-Cookie', `${CLIENT_COOKIE}=${payload}.${signClient(payload)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${CLIENT_MAX_AGE_S}${https ? '; Secure' : ''}`);
}

export function clearClientCookie(res) {
  res.setHeader('Set-Cookie', `${CLIENT_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

/** True when the client page was opened by the agency ("Open as the client"). */
export function clientAgencyView(req) {
  const raw = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${CLIENT_COOKIE}=`));
  if (!raw || !clientSession(req)) return false;
  try { return JSON.parse(Buffer.from(raw.slice(CLIENT_COOKIE.length + 1).split('.')[0], 'base64url').toString()).a === 1; } catch { return false; }
}

/** The signed-in client's account id, or null. */
export function clientSession(req) {
  const raw = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${CLIENT_COOKIE}=`));
  if (!raw) return null;
  const [payload, sig] = raw.slice(CLIENT_COOKIE.length + 1).split('.');
  if (!payload || !sig || !safeEqual(sig, signClient(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() && Number.isInteger(data.c) ? data.c : null;
  } catch {
    return null;
  }
}

export function requireBoss(req, res, next) {
  if (sessionUser(req)) return next();
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  return res.redirect('/login');
}

// Sliding-window counters kept in memory.
const hits = new Map();
function recent(key, windowMs) {
  const list = (hits.get(key) || []).filter((t) => Date.now() - t < windowMs);
  list.length ? hits.set(key, list) : hits.delete(key);
  return list;
}
function record(key) {
  if (hits.size > 5000) hits.clear();
  hits.set(key, [...(hits.get(key) || []), Date.now()]);
}

// Login: 8 wrong passwords per visitor per 10 minutes.
export const loginAllowed = (ip) => recent(`login:${ip}`, 600000).length < 8;
export const loginFailed = (ip) => record(`login:${ip}`);

// Account lockout: 5 failed sign-ins (wrong password or wrong code) on one account within 15 minutes lock that
// account for 15 minutes, from every address.
const LOCK_FAILS = 5;
const LOCK_MS = 15 * 60000;
const acct = (name) => `acct:${String(name || '').trim().toLowerCase()}`;
export function accountLocked(name) {
  const list = recent(acct(name), LOCK_MS);
  return list.length >= LOCK_FAILS ? Math.ceil((list[list.length - 1] + LOCK_MS - Date.now()) / 60000) : 0;
}
export const accountFailed = (name) => record(acct(name));
export const accountSucceeded = (name) => hits.delete(acct(name));

// Between the password and the code: a signed ticket that lasts 5 minutes and opens nothing by itself.
const TICKET_MS = 5 * 60000;
export function issueTicket(data) {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + TICKET_MS })).toString('base64url');
  return `${payload}.${sign(`mfa-ticket:${payload}`)}`;
}
export function readTicket(ticket) {
  const [payload, sig] = String(ticket || '').split('.');
  if (!payload || !sig || !safeEqual(sig, sign(`mfa-ticket:${payload}`))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

/** Limit requests per visitor, and to 5x that in total so one PC's AI can't be flooded. */
export function rateLimit(name, max, windowMs) {
  return (req, res, next) => {
    const mine = `${name}:${req.ip}`;
    const all = `${name}:*`;
    if (recent(mine, windowMs).length >= max || recent(all, windowMs).length >= max * 5) {
      return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes.' });
    }
    record(mine);
    record(all);
    next();
  };
}
