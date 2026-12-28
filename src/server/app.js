// HTTP server: Boss Command Center (login, API, dashboard), client demo sites and their public endpoints.
import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { demoGuard, withoutOldGuard } from '../employees/watermark.js';
import { FreshError, freshPreview, rewriteLedger, startFresh } from '../workflow/fresh.js';
import { ResetError, resetPreview, resetWorkspace } from '../workflow/reset.js';
import { draftFinishedMessage } from '../workflow/finished.js';
import { TOWNS } from '../employees/places.js';
import { mailScriptConfigured } from '../bridges/email.js';
import { createDemoClient, demoClientInfo, demoWorkspaceId } from '../workflow/democlient.js';
import { LaunchError, readiness, sendable, startSendAll, stopSendAll } from '../workflow/launch.js';
import { DISTRICTS } from '../employees/andris.js';
import { PlanError, plansOf, setPlan, writeQuote } from '../workflow/plans.js';
import { BookingError, bookingById, bookingForGuest, bookingForRestaurant, createBooking, decideBooking, guestCancel, listAllBookings, niceDate, siteFor, slotsFor, today as bookingsToday } from '../workflow/bookings.js';
import { join, resolve } from 'node:path';
import { EMPLOYEES, findEmployee } from '../config/employees.js';
import { db } from '../db/index.js';
import { addBooking, editOutput, getChatHistory, getOutput, getLead, listBookings, listLeads, listOutputs, updateLead } from '../db/records.js';
import { TaskError, countByStatus, createTask, editTask, getTask, getTaskEvents, listTasks, setStatus } from '../workflow/tasks.js';
import { runningTasks } from '../workflow/worker.js';
import { ApprovalError, decide } from '../workflow/approvals.js';
import { MailError, SENDABLE, mailStatus, collectReplies, recipientFor, refreshMailStatus, sendOutput } from '../workflow/mailbox.js';
import { packageReport, startPackages } from '../workflow/packages.js';
import { createProject, listProjects, logProject, projectDetail } from '../workflow/projects.js';
import { WebsiteError, dropDemos, editWebsite, listWebsites, putOnline, rebuildWebsite, takeOffline } from '../workflow/websites.js';
import { mailbook } from '../workflow/mailbook.js';
import { MAIL_TAB, PROJECTS_TAB, SITES_TAB, syncTabs, tabsProblem } from '../ledger/tabs.js';
import { LEDGER_TAB } from '../ledger/schema.js';
import { agencyReport, reportCsv, rangeFor } from '../reports/agency.js';
import { buildBriefFromDb, emailConfigured, sendDailyBrief } from '../reports/brief-service.js';
import { chat } from '../chat/assistant.js';
import { answerVisitor, loadKnowledge } from '../chat/visitor.js';
import { aiAvailable, aiProblem, MODEL, PROVIDER } from '../ai/index.js';
import { ledgerStatus } from '../ledger/sync.js';
import { accountFailed, accountLocked, accountSucceeded, checkCredentials, clientAgencyView, clearClientCookie, clearCookie, clientSession, issueClientCookie, issueCookie, issueTicket, loginAllowed, loginFailed, rateLimit, readTicket, requireBoss, sessionRole, sessionUser } from './auth.js';
import { audit, auditLog } from '../security/audit.js';
import { checkMfa, confirmMfa, disableMfa, forceMfa, mfaEnabled, startMfa } from '../security/mfa.js';
import { maskForGuest } from '../security/mask.js';
import { guestAllowed, checkGuest, createGuestLogin, demoForced, guestBlocked, guestInfo, heldEmails, isDemoMode, setDemoMode, setGuestLogin } from '../workflow/demo.js';
import { ClientError, changeClientPassword, checkClient, clientAnswerQuote, clientChoosePlan, clientPlans, clientRequestQuote, clientAddPhoto, clientBookings, clientDecideBooking, clientSaveBookingSettings, clientProfile, saveClientProfile, clientApprove, clientContent, clientLive, clientLiveChange, clientRemovePhoto, clientSaveMenu, clientSaveTexts, clientUpdateDetails, clientDraftFile, clientMessage, clientProject, clientLoginInfo, createClientLogin, emailClientLogin, setClientEmail, setClientLogin, suggestedLoginEmail, clientPasswordIs } from '../workflow/clients.js';
import { getSetting, setSetting } from '../db/index.js';
import { FILES_DIR, SITES_DIR } from '../employees/common.js';
import { kitFor } from '../employees/kit.js';
import { GROUPS, GROUP_OF, VIDEOS, addPhoto, addedPhotos, hideLibraryPhoto, libraryGroup, mediaByToken, mediaFile, mediaSrc, removePhoto } from '../photos/library.js';
import { getDetails, saveDetails } from '../employees/sitebuild.js';
import QRCode from 'qrcode';
import { WorkspaceError, approveBuild, ensureWorkspace, finalTouch, getWorkspace, listOrders, listWorkspaces, placeOrder, proposePlan, publishWorkspace, say, setOrderStatus, updateWorkspace } from '../workflow/workspaces.js';

const PUBLIC_DIR = resolve('public');
export const LEAD_STATUSES = ['New', 'Preparing', 'Draft ready', 'Approved to send', 'Contacted', 'Replied', 'Interested', 'Follow up later', 'Not interested', 'No need found', 'Do not contact', 'Dismissed', 'Won'];

function withRecipient(o) {
  if (!SENDABLE.includes(o.kind)) return o;
  const { to, why } = recipientFor(o);
  // Held: approved and kept back in demo mode (a test copy only). Queued: waiting in Send all approved.
  const held = o.status === 'approved' && Boolean(db.prepare('SELECT 1 FROM sent_messages WHERE output_id = ? AND test = 1').get(o.id));
  const queued = Boolean(db.prepare("SELECT 1 FROM send_queue WHERE output_id = ? AND status = 'queued'").get(o.id));
  return { ...o, send_to: to, send_problem: why, held, queued };
}

const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Only a tunnel on this PC may tell us the visitor's real address and protocol.
  // On Render there is exactly one proxy in front (TRUST_PROXY=1).
  app.set('trust proxy', process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : 'loopback');
  app.use('/api/photos', express.json({ limit: '4mb' }));
  app.use('/api/client/photos', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '200kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    // Over HTTPS (Render): browsers must use HTTPS for a year.
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // The agency's own pages (sign-in, Command Center, client page): scripts only from this server, no inline code.
    if (/^\/(login|app|client)\/?$/.test(req.path)) {
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  const who = (role) => (role === 'boss' ? 'owner' : 'guest');
  // Audit: every change made through the API by the owner, the guest login or a client (method, address, result;
  // never the body, so no passwords or message text). Sign-ins are recorded by their own routes.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || /^\/(login|logout|client\/login|client\/logout|public)\b/.test(req.path)) return next();
    const path = `/api${req.path}`.replace(/[0-9a-f]{32}/g, ':token');
    res.on('finish', () => {
      const role = sessionRole(req);
      const client = role ? null : clientSession(req);
      if (!role && !client) return;
      audit({ actor: role ? who(role) : `client #${client}`, role: role || 'client', action: `${req.method} ${path}`, ok: res.statusCode < 400, ip: req.ip });
    });
    next();
  });

  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      const status = err instanceof TaskError || err instanceof ApprovalError || err instanceof MailError || err instanceof WebsiteError || err instanceof WorkspaceError || err instanceof ClientError ? 400 : 500;
      if (status === 500) console.error(err);
      res.status(status).json({ error: err.message });
    }
  };

  // ---------- public ----------
  app.get('/', (req, res) => res.redirect(sessionUser(req) ? '/app' : '/login'));
  app.get('/login', (req, res) => res.sendFile(join(PUBLIC_DIR, 'login.html')));
  app.get('/health', (req, res) => res.json({ ok: true }));
  // Sign-in: the password, then (when two-step login is on) a code from the authenticator app. 5 failures on one
  // account lock it for 15 minutes; 8 from one address within 10 minutes block that address. All recorded.
  const tooMany = (req, res, name, actor = 'unknown') => {
    if (!loginAllowed(req.ip)) { audit({ actor, action: 'sign-in blocked: too many attempts from this address', ok: false, ip: req.ip }); res.status(429).json({ error: 'Too many attempts. Wait 10 minutes.' }); return true; }
    const mins = accountLocked(name);
    if (mins) { audit({ actor, action: 'sign-in refused: account locked', ok: false, ip: req.ip }); res.status(429).json({ error: `This account is locked for ${mins} more minute(s) after too many failed sign-ins.` }); return true; }
    return false;
  };
  const signedIn = (req, res, u, role) => {
    accountSucceeded(u);
    issueCookie(res, u, req.secure, role);
    audit({ actor: who(role), role, action: 'signed in', ip: req.ip });
    res.json({ ok: true, role });
  };
  app.post('/api/login', (req, res) => {
    const { username, password } = req.body || {};
    const u = String(username || '').trim(), p = String(password || '');
    if (tooMany(req, res, u)) return;
    // The Boss, or the guest login (only while it is on and demo mode is on).
    const role = checkCredentials(u, p) ? 'boss' : checkGuest(u, p) ? 'guest' : null;
    if (!role) {
      loginFailed(req.ip);
      accountFailed(u);
      audit({ actor: 'unknown', action: 'sign-in failed: wrong username or password', ok: false, ip: req.ip });
      return res.status(401).json({ error: 'Wrong username or password' });
    }
    if (mfaEnabled(who(role))) return res.json({ mfa: true, ticket: issueTicket({ u, r: role }) });
    signedIn(req, res, u, role);
  });
  app.post('/api/login/mfa', (req, res) => {
    const t = readTicket(req.body?.ticket);
    if (!t?.r) return res.status(401).json({ error: 'The sign-in expired. Enter your password again.' });
    if (tooMany(req, res, t.u, who(t.r))) return;
    if (t.r === 'guest' && !guestAllowed()) return res.status(401).json({ error: 'The guest login is off.' });
    if (!checkMfa(who(t.r), req.body?.code)) {
      loginFailed(req.ip);
      accountFailed(t.u);
      audit({ actor: who(t.r), role: t.r, action: 'sign-in failed: wrong two-step code', ok: false, ip: req.ip });
      return res.status(401).json({ error: 'That code is not right. Use the newest code from your authenticator app.' });
    }
    signedIn(req, res, t.u, t.r);
  });
  app.post('/api/logout', (req, res) => {
    if (sessionRole(req)) audit({ actor: who(sessionRole(req)), role: sessionRole(req), action: 'signed out', ip: req.ip });
    clearCookie(res);
    res.json({ ok: true });
  });

  // The cinematic template's shared files (styles, animations, booking form, chatbot).
  // A copy of a site put up on another website cannot borrow these files (its pages would be sent from elsewhere).
  app.use('/tpl/cinematic', (req, res, next) => {
    let from = null;
    try { from = req.get('referer') ? new URL(req.get('referer')).host : null; } catch { /* no usable address */ }
    if (from && from !== req.get('host')) return res.status(403).send('These files belong to OpenSign AI.');
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  }, express.static(resolve('templates/cinematic'), { maxAge: '1h', index: false, dotfiles: 'deny', extensions: false, setHeaders: (res, p) => { if (/\.(md|html)$/.test(p)) res.statusCode = 404; } }));
  // Photos: public at their long random address (sites show them); by number only for the signed-in Boss.
  app.get('/media/:id', (req, res) => {
    const key = req.params.id;
    const m = /^\d+$/.test(key) ? (sessionUser(req) ? mediaFile(Number(key)) : null) : mediaByToken(key);
    if (!m) return res.status(404).send('Not found');
    if (m.url) return res.redirect(m.url);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type(m.mime).send(Buffer.from(m.data, 'base64'));
  });

  // A demo page with the agency's corner watermark added if it has none yet (an older full-page one is swapped); false for any other page.
  function sendDemo(file, req, res) {
    if (!existsSync(file)) return false;
    const html = withoutOldGuard(readFileSync(file, 'utf8'));
    if (!/name="robots" content="noindex/.test(html) || html.includes('class="os-wm"')) return false;
    const business = (/<title>([^<·]*)/.exec(html)?.[1] || '').trim().replace(/&amp;/g, '&');
    const guard = demoGuard({ host: req.hostname, business });
    const end = html.lastIndexOf('</body>');
    res.type('html').send(end < 0 ? html + guard : `${html.slice(0, end)}${guard}\n${html.slice(end)}`);
    return true;
  }

  // Client demo sites, the chat widget, and their public endpoints.
  // Pages are written by the AI model, so they run sandboxed (no access to the Boss's session),
  // and only approved ones are public; drafts are for the signed-in Boss.
  app.use('/sites', (req, res, next) => {
    const slug = req.path.split('/')[1] || '';
    if (!/^[a-z0-9-]+$/.test(slug) || /\.json$/i.test(req.path)) return res.status(404).send('Not found');
    const approved = db.prepare("SELECT 1 FROM outputs WHERE kind = 'site' AND client_slug = ? AND status IN ('approved','published') LIMIT 1").get(slug);
    if ((!approved || /\/draft-[^/]*\.html$/i.test(decodeURIComponent(req.path))) && !sessionUser(req)) return res.status(404).send('Not found');
    res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-popups');
    // Demo pages (they carry noindex) made before the watermark existed get it as they are sent.
    const rel = decodeURIComponent(req.path).replace(/\/$/, '/index.html');
    if (/^\/[a-z0-9-]+\/[a-z0-9.-]*\.html$/i.test(rel) && sendDemo(join(SITES_DIR, rel), req, res)) return;
    next();
  }, express.static(resolve(SITES_DIR), { index: 'index.html', dotfiles: 'deny' }));
  // Sandboxed pages have no origin of their own, so the public endpoints must allow any origin (no cookies involved).
  app.use(['/api/public', '/widget'], (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  // Per restaurant: one guest's address may send 10 in 10 minutes, and each restaurant takes up to 50 in 10 minutes.
  app.post('/api/public/booking/:slug', (req, res, next) => rateLimit(`booking-${String(req.params.slug).slice(0, 60)}`, 10, 600000)(req, res, next));
  app.post('/api/public/order/:slug', rateLimit('order', 15, 600000));
  app.post('/api/public/order/:slug', wrap((req, res) => {
    if (!/^[a-z0-9-]+$/.test(req.params.slug)) return res.status(404).json({ error: 'Unknown menu' });
    res.json(placeOrder(req.params.slug, req.body || {}));
  }));
  app.post('/api/public/chat/:slug', rateLimit('chat', 20, 600000));
  app.get('/widget/chatbot.js', (req, res) => res.sendFile(join(PUBLIC_DIR, 'widget', 'chatbot.js')));
  // A guest books on a client site (its form or its chatbot): checked, saved, the restaurant and the guest emailed.
  app.post('/api/public/booking/:slug', (req, res) => {
    const b = req.body || {};
    // Pages made before this change send "when" and "contact" as text: read them the same way.
    const [d, t] = String(b.when || '').split(' ');
    const [e, ph] = String(b.contact || '').split(' / ');
    const input = { name: b.name, email: b.email ?? e, phone: b.phone ?? ph, date: b.date ?? d, time: b.time ?? t, guests: b.guests ?? b.party_size, notes: b.notes ?? b.message };
    try {
      const r = createBooking(req.params.slug, input, b.source === 'chatbot' ? 'chatbot' : 'form');
      res.json({ ok: true, ref: r.ref, status: r.status });
    } catch (err) {
      if (err instanceof BookingError) return res.status(err.status).json({ error: err.message });
      console.error(err);
      res.status(500).json({ error: 'The booking did not go through. Please call instead.' });
    }
  });
  // The times still free on a date (opening hours, notice, and full time slots).
  app.get('/api/public/slots/:slug', (req, res) => {
    const site = siteFor(req.params.slug);
    const date = String(req.query.date || '');
    if (!site || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(404).json({ error: 'Unknown site or date' });
    const full = site.settings.maxPerSlot ? new Set(db.prepare("SELECT time FROM bookings WHERE client_slug = ? AND date = ? AND status IN ('waiting','confirmed') GROUP BY time HAVING COUNT(*) >= ?").all(site.slug, date, site.settings.maxPerSlot).map((r) => r.time)) : new Set();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ slots: slotsFor(site, date).filter((x) => !full.has(x)), maxGuests: site.rules.maxGuests, open: site.settings.enabled });
  });

  // ---------- booking links in emails: the restaurant decides, the guest cancels (no sign-in; the link is the key) ----------
  const bookingPage = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${escHtml(title)}</title>
<style>body{font-family:Arial,sans-serif;background:#f4f6f9;color:#1c2430;margin:0;padding:24px}main{max-width:520px;margin:0 auto;background:#fff;border-radius:14px;padding:24px;box-shadow:0 4px 20px rgba(0,0,0,.06)}h1{font-size:22px;margin:0 0 6px}.k{color:#5a6472;font-size:14px}.row{margin:6px 0}.st{display:inline-block;padding:3px 10px;border-radius:999px;font-size:13px;font-weight:600;background:#eef1f5}.st.confirmed{background:#dff3e8;color:#1d6b43}.st.declined,.st.cancelled{background:#fde7e5;color:#b42318}.st.waiting{background:#fff2d6;color:#7a5600}textarea{width:100%;box-sizing:border-box;font:inherit;padding:8px;border:1px solid #cfd6e0;border-radius:8px;margin:10px 0}button{font:inherit;font-weight:600;border:0;border-radius:999px;padding:11px 18px;cursor:pointer;margin:4px 6px 0 0}.ok{background:#1d6b43;color:#fff}.no{background:#fff;color:#b42318;border:1px solid #f1c4c0}</style></head><body><main>${body}</main></body></html>`;
  const details = (b) => `<div class="row"><b>${escHtml(b.name)}</b> · ${escHtml(b.guests)} ${Number(b.guests) === 1 ? 'guest' : 'guests'}</div><div class="row">${escHtml(niceDate(b.date))} at ${escHtml(b.time)}</div><div class="row k">${escHtml(b.phone || '')} · ${escHtml(b.email || '')}</div>${b.message ? `<div class="row k">Note: ${escHtml(b.message)}</div>` : ''}<div class="row k">Reference ${escHtml(b.ref)} · <span class="st ${escHtml(b.status)}">${escHtml(b.status)}</span></div>`;
  const noStore = (res) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer'); };
  app.get('/b/:token', (req, res) => {
    noStore(res);
    const b = bookingForRestaurant(req.params.token);
    if (!b) return res.status(404).send(bookingPage('Not found', '<h1>Booking not found</h1><p class="k">The link may be old: old bookings are deleted after a while.</p>'));
    // Showing the page changes nothing (email programs open links to check them); only a button press does.
    const act = b.status === 'waiting'
      ? `<form method="post"><textarea name="note" rows="2" maxlength="300" placeholder="A note for the guest (optional)"></textarea><button class="ok" name="action" value="confirm">Confirm booking</button><button class="no" name="action" value="decline">Decline</button></form>`
      : b.status === 'confirmed' && b.date >= bookingsToday() ? `<form method="post"><textarea name="note" rows="2" maxlength="300" placeholder="Why, for the guest (optional)"></textarea><button class="no" name="action" value="cancel">Cancel this booking</button></form>` : '';
    res.send(bookingPage('Booking request', `<h1>Booking request</h1>${details(b)}${act}`));
  });
  app.post('/b/:token', express.urlencoded({ extended: false, limit: '4kb' }), rateLimit('booking-decide', 30, 600000), async (req, res) => {
    noStore(res);
    try {
      const b = await decideBooking(bookingForRestaurant(req.params.token), String(req.body?.action || ''), req.body?.note, 'restaurant');
      res.send(bookingPage('Done', `<h1>${b.status === 'confirmed' ? 'Confirmed' : b.status === 'declined' ? 'Declined' : 'Cancelled'}</h1><p class="k">${b.email ? `We have emailed ${escHtml(b.name.split(' ')[0])}.` : ''}</p>${details(b)}`));
    } catch (err) {
      res.status(err.status || 400).send(bookingPage('Not done', `<h1>Not done</h1><p class="k">${escHtml(err.message)}</p>`));
    }
  });
  app.get('/g/:token', (req, res) => {
    noStore(res);
    const b = bookingForGuest(req.params.token);
    if (!b) return res.status(404).send(bookingPage('Not found', '<h1>Booking not found</h1>'));
    const can = ['waiting', 'confirmed'].includes(b.status) && b.date >= bookingsToday();
    res.send(bookingPage('Your booking', `<h1>Your booking</h1>${details(b)}${can ? '<form method="post"><button class="no" name="action" value="cancel">Cancel my booking</button></form>' : ''}`));
  });
  app.post('/g/:token', express.urlencoded({ extended: false, limit: '1kb' }), rateLimit('booking-cancel', 20, 600000), async (req, res) => {
    noStore(res);
    try {
      const b = await guestCancel(bookingForGuest(req.params.token));
      res.send(bookingPage('Cancelled', `<h1>Your booking is cancelled</h1><p class="k">We have told them. Thank you for letting them know.</p>${details(b)}`));
    } catch (err) {
      res.status(err.status || 400).send(bookingPage('Not done', `<h1>Not done</h1><p class="k">${escHtml(err.message)}</p>`));
    }
  });
  app.get('/api/public/chat/:slug', (req, res) => {
    const kb = loadKnowledge(req.params.slug);
    if (!kb) return res.status(404).json({ error: 'No chatbot' });
    res.json({ business_name: kb.business_name, greeting: kb.greeting });
  });
  app.post('/api/public/chat/:slug', wrap(async (req, res) => {
    const { message, history } = req.body || {};
    if (!message || String(message).length > 1000) return res.status(400).json({ error: 'Message required (max 1000 characters)' });
    if (!aiAvailable()) return res.status(503).json({ error: 'Chatbot is offline' });
    const hist = Array.isArray(history) ? history.slice(-10).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 1000) })) : [];
    const out = await answerVisitor(req.params.slug, hist, String(message));
    res.json({ reply: out.reply, booked: Boolean(out.booking) });
  }));

  // ---------- Boss only ----------
  // ---------- a client's own login: their project only ----------
  app.get('/client', (req, res) => res.sendFile(join(PUBLIC_DIR, clientSession(req) ? 'client.html' : 'client-login.html')));
  app.post('/api/client/login', (req, res) => {
    const email = String(req.body?.email || req.body?.username || '').trim();
    if (tooMany(req, res, `client:${email}`)) return;
    const a = checkClient(email, String(req.body?.password || ''));
    if (!a) {
      loginFailed(req.ip);
      accountFailed(`client:${email}`);
      audit({ actor: 'unknown', role: 'client', action: 'client sign-in failed: wrong email or password', ok: false, ip: req.ip });
      return res.status(401).json({ error: 'Wrong email or password' });
    }
    if (mfaEnabled(a.id)) return res.json({ mfa: true, ticket: issueTicket({ c: a.id, e: email }) });
    accountSucceeded(`client:${email}`);
    issueClientCookie(res, a.id, req.secure);
    audit({ actor: `client #${a.id}`, role: 'client', action: 'client signed in', ip: req.ip });
    res.json({ ok: true });
  });
  app.post('/api/client/login/mfa', (req, res) => {
    const t = readTicket(req.body?.ticket);
    if (!Number.isInteger(t?.c)) return res.status(401).json({ error: 'The sign-in expired. Enter your password again.' });
    if (tooMany(req, res, `client:${t.e}`, `client #${t.c}`)) return;
    if (!checkMfa(t.c, req.body?.code)) {
      loginFailed(req.ip);
      accountFailed(`client:${t.e}`);
      audit({ actor: `client #${t.c}`, role: 'client', action: 'client sign-in failed: wrong two-step code', ok: false, ip: req.ip });
      return res.status(401).json({ error: 'That code is not right. Use the newest code from your authenticator app.' });
    }
    accountSucceeded(`client:${t.e}`);
    issueClientCookie(res, t.c, req.secure);
    audit({ actor: `client #${t.c}`, role: 'client', action: 'client signed in', ip: req.ip });
    res.json({ ok: true });
  });
  app.post('/api/client/logout', (req, res) => { clearClientCookie(res); res.json({ ok: true }); });
  // Two-step login for a client: their choice, in their own page.
  app.get('/api/client/mfa', (req, res) => { const id = clientSession(req); id ? res.json({ enabled: mfaEnabled(id) }) : res.status(401).json({ error: 'Please sign in.' }); });
  app.post('/api/client/mfa/setup', wrap(async (req, res) => {
    const id = clientSession(req);
    if (!id || clientAgencyView(req)) return res.status(403).json({ error: 'Only the client can set this up, signed in with their own password.' });
    const a = db.prepare('SELECT email FROM client_accounts WHERE id = ?').get(id);
    res.json(await startMfa(id, a?.email || `client ${id}`));
  }));
  app.post('/api/client/mfa/confirm', (req, res) => {
    const id = clientSession(req);
    if (!id || clientAgencyView(req)) return res.status(403).json({ error: 'Please sign in.' });
    const ok = confirmMfa(id, req.body?.code);
    audit({ actor: `client #${id}`, role: 'client', action: ok ? 'two-step login turned on' : 'two-step setup: wrong code', ok, ip: req.ip });
    ok ? res.json({ ok: true }) : res.status(400).json({ error: 'That code is not right. Type the newest code your app shows.' });
  });
  app.post('/api/client/mfa/disable', (req, res) => {
    const id = clientSession(req);
    if (!id || clientAgencyView(req)) return res.status(403).json({ error: 'Please sign in.' });
    const ok = clientPasswordIs(id, req.body?.password) && checkMfa(id, req.body?.code);
    audit({ actor: `client #${id}`, role: 'client', action: ok ? 'two-step login turned off' : 'turning two-step login off refused', ok, ip: req.ip });
    if (!ok) return res.status(401).json({ error: 'Your password or code is not right.' });
    disableMfa(id);
    res.json({ ok: true });
  });
  const asClient = (fn) => wrap(async (req, res) => {
    const id = clientSession(req);
    if (!id) return res.status(401).json({ error: 'Please sign in.' });
    await fn(id, req, res);
  });
  // demoMode: nothing is sent; agencyView: the agency opened this page to see what the client sees.
  app.get('/api/client/project', asClient((id, req, res) => res.json({ ...clientProject(id), demoMode: isDemoMode(), agencyView: clientAgencyView(req) })));
  app.post('/api/client/message', rateLimit('client-msg', 20, 600000));
  app.post('/api/client/message', asClient((id, req, res) => res.json(clientMessage(id, req.body || {}))));
  app.post('/api/client/approve', asClient((id, req, res) => res.json(clientApprove(id))));
  app.get('/api/client/live', asClient((id, req, res) => res.json(clientLive(id))));
  app.post('/api/client/live', rateLimit('client-live', 10, 600000));
  app.post('/api/client/live', asClient((id, req, res) => res.json(clientLiveChange(id, req.body?.text))));
  // Their "My business" dashboard: name and words, menu, photos.
  app.get('/api/client/bookings', asClient((id, req, res) => res.json(clientBookings(id))));
  app.post('/api/client/bookings/:bid', rateLimit('client-bookings', 60, 600000));
  app.post('/api/client/bookings/:bid', asClient(async (id, req, res) => res.json(await clientDecideBooking(id, req.params.bid, String(req.body?.action || ''), req.body?.note))));
  app.post('/api/client/booking-settings', asClient((id, req, res) => res.json(clientSaveBookingSettings(id, req.body || {}))));
  // Plans and payment (no money moves yet: the team confirms the plan and writes quotes).
  app.get('/api/client/plans', asClient((id, req, res) => res.json(clientPlans(id))));
  app.post('/api/client/plans', rateLimit('client-plans', 20, 600000));
  app.post('/api/client/plans', asClient((id, req, res) => res.json(clientChoosePlan(id, String(req.body?.plan || '')))));
  app.post('/api/client/quotes', rateLimit('client-quotes', 10, 600000));
  app.post('/api/client/quotes', asClient((id, req, res) => res.json(clientRequestQuote(id, req.body || {}))));
  app.post('/api/client/quotes/:qid', asClient((id, req, res) => res.json(clientAnswerQuote(id, req.params.qid, req.body?.accept === true))));
  app.post('/api/client/password', rateLimit('client-password', 8, 600000));
  app.post('/api/client/password', asClient((id, req, res) => res.json(changeClientPassword(id, req.body?.current, req.body?.next))));
  app.get('/api/client/profile', asClient((id, req, res) => res.json(clientProfile(id))));
  app.post('/api/client/profile', rateLimit('client-profile', 20, 600000));
  app.post('/api/client/profile', asClient((id, req, res) => res.json(saveClientProfile(id, req.body || {}))));
  app.get('/api/client/content', asClient((id, req, res) => res.json(clientContent(id))));
  app.post('/api/client/texts', rateLimit('client-texts', 30, 600000));
  app.post('/api/client/texts', asClient((id, req, res) => res.json(clientSaveTexts(id, req.body || {}))));
  app.post('/api/client/menu', rateLimit('client-menu', 30, 600000));
  app.post('/api/client/menu', asClient((id, req, res) => res.json(clientSaveMenu(id, req.body?.menu))));
  app.post('/api/client/photos', rateLimit('client-photos', 40, 600000));
  app.post('/api/client/photos', asClient((id, req, res) => res.json(clientAddPhoto(id, req.body || {}))));
  app.post('/api/client/photos/:pid/remove', asClient((id, req, res) => res.json(clientRemovePhoto(id, req.params.pid))));
  app.post('/api/client/details', rateLimit('client-details', 20, 600000));
  app.post('/api/client/details', asClient((id, req, res) => res.json(clientUpdateDetails(id, req.body || {}))));
  // Their drafts, watermarked like every demo, sandboxed like every site page.
  app.get('/client/preview/:which', (req, res) => {
    const id = clientSession(req);
    const file = id ? clientDraftFile(id, req.params.which) : null;
    if (!file || !existsSync(file)) return res.status(404).send('Not found');
    // Shown inside the client's own page (the live studio), and nowhere else.
    res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-popups; frame-ancestors 'self'");
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cache-Control', 'no-store');
    // The data folder may be given as a relative path (./data on Render); sendFile needs a full one.
    if (!sendDemo(file, req, res)) res.sendFile(resolve(file));
  });

  app.use(['/app', '/files', '/api'], requireBoss);
  // The guest login never sees an email address or phone number in full (data minimisation, see security/mask.js).
  app.use('/api', (req, res, next) => {
    if (sessionRole(req) !== 'guest') return next();
    const json = res.json.bind(res);
    res.json = (body) => json(maskForGuest(body));
    next();
  });
  // The guest login sees and tries everything, except the switches that matter and anything that deletes.
  app.use('/api', (req, res, next) => {
    if (sessionRole(req) === 'guest' && guestBlocked(req.method, req.baseUrl + req.path)) return res.status(403).json({ error: 'The guest login cannot do this. Only the owner of the agency can.' });
    next();
  });
  app.get('/app', (req, res) => res.sendFile(join(PUBLIC_DIR, 'app.html')));
  app.use('/files', (req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'self' 'unsafe-inline' data:; script-src 'none'");
    next();
  }, express.static(resolve(FILES_DIR), { dotfiles: 'deny' }));
  app.use('/assets', express.static(PUBLIC_DIR));
  app.get('/vendor/chart.js', (req, res) => res.sendFile(resolve('node_modules/chart.js/dist/chart.umd.min.js')));

  // Demo mode, the guest login, and the emails demo mode held back.
  // Only the owner, typing their password again, can turn demo mode off and start the agency live.
  app.post('/api/demo-mode', wrap(async (req, res) => {
    if (sessionRole(req) !== 'boss') return res.status(403).json({ error: 'Only the owner can change this.' });
    const on = Boolean(req.body?.on);
    if (!on && !checkCredentials(String(sessionUser(req) || ''), String(req.body?.password || ''))) return res.status(401).json({ error: 'That is not your password. The agency stays in demo mode.' });
    // Before going live: is the Gmail script live too? If it is still in test mode, the Boss must accept that twice.
    if (!on && mailScriptConfigured()) {
      await refreshMailStatus().catch(() => {});
      const m = mailStatus();
      if (m.live === false && req.body?.acceptTestMode !== 'TEST MODE') return res.status(409).json({ warning: 'gmail_test_mode', error: 'Your Gmail script is still in test mode (LIVE = false): approved emails would go to you, not to the businesses. Set LIVE = true in the script first, or go live anyway to test.' });
    }
    try { res.json({ on: setDemoMode(on) }); } catch (err) { res.status(400).json({ error: err.message }); }
  }));
  app.get('/api/held-emails', wrap((req, res) => res.json(heldEmails())));
  app.get('/api/guest-login', wrap((req, res) => res.json({ login: guestInfo() })));
  // A new guest login (or new password) always comes with a new two-step secret, shown once to the owner.
  app.post('/api/guest-login', wrap(async (req, res) => {
    if (sessionRole(req) !== 'boss') return res.status(403).json({ error: 'Only the owner can do this.' });
    const g = createGuestLogin();
    res.json({ ...g, mfa: await forceMfa('guest', g.username) });
  }));

  // Two-step login for the owner: set up (QR code), confirm with a code, turn off with password and code.
  app.get('/api/mfa', (req, res) => res.json({ owner: mfaEnabled('owner'), guest: mfaEnabled('guest'), forcedOff: process.env.BOSS_MFA_OFF === '1' }));
  app.post('/api/mfa/setup', wrap(async (req, res) => {
    if (sessionRole(req) !== 'boss') return res.status(403).json({ error: 'Only the owner can do this.' });
    res.json(await startMfa('owner', 'owner'));
  }));
  app.post('/api/mfa/confirm', (req, res) => {
    if (sessionRole(req) !== 'boss') return res.status(403).json({ error: 'Only the owner can do this.' });
    const ok = confirmMfa('owner', req.body?.code);
    audit({ actor: 'owner', role: 'boss', action: ok ? 'two-step login turned on' : 'two-step setup: wrong code', ok, ip: req.ip });
    ok ? res.json({ ok: true }) : res.status(400).json({ error: 'That code is not right. Type the newest code your app shows.' });
  });
  app.post('/api/mfa/disable', (req, res) => {
    if (sessionRole(req) !== 'boss') return res.status(403).json({ error: 'Only the owner can do this.' });
    const ok = checkCredentials(String(sessionUser(req) || ''), String(req.body?.password || '')) && checkMfa('owner', req.body?.code);
    audit({ actor: 'owner', role: 'boss', action: ok ? 'two-step login turned off' : 'turning two-step login off refused', ok, ip: req.ip });
    if (!ok) return res.status(401).json({ error: 'Your password or code is not right.' });
    disableMfa('owner');
    res.json({ ok: true });
  });
  // The demo client (a made-up café for a lecturer or visitor): made by the owner, credentials shown once.
  app.get('/api/demo-client', (req, res) => res.json({ client: demoClientInfo() }));
  app.post('/api/demo-client', wrap(async (req, res) => {
    if (sessionRole(req) !== 'boss') return res.status(403).json({ error: 'Only the owner can do this.' });
    res.json(await createDemoClient());
  }));
  // The audit log (the guest sees it with addresses masked).
  app.get('/api/audit', wrap((req, res) => res.json(auditLog({ limit: req.query.limit, actor: req.query.actor || undefined, action: req.query.q || undefined, failedOnly: req.query.failed === '1' }))));
  app.put('/api/guest-login', wrap((req, res) => { try { res.json(setGuestLogin(Boolean(req.body?.on))); } catch (err) { res.status(400).json({ error: err.message }); } }));
  // "Open as the client": the agency sees this workspace exactly as its client does, without their password.
  app.post('/api/workspaces/:id/view-as-client', wrap((req, res) => {
    // Real clients' pages stay private from the guest login: it uses its own demo client login.
    if (sessionRole(req) !== 'boss' && Number(req.params.id) !== demoWorkspaceId()) return res.status(403).json({ error: 'The guest login cannot open a real client\'s page. Open Demo Kafejnīca, or use the demo client login.' });
    const id = Number(req.params.id);
    if (!getWorkspace(id)) return res.status(404).json({ error: 'Workspace not found' });
    let a = db.prepare('SELECT id, disabled FROM client_accounts WHERE workspace_id = ?').get(id);
    // No login yet: a placeholder one, so the client page has someone to show (the real email comes when the Boss makes the login).
    if (!a) { createClientLogin(id, `client-${id}@demo.invalid`); a = db.prepare('SELECT id, disabled FROM client_accounts WHERE workspace_id = ?').get(id); }
    if (a.disabled) return res.status(400).json({ error: 'This client login is turned off. Turn it on first.' });
    issueClientCookie(res, a.id, req.secure, true);
    res.json({ ok: true, url: '/client' });
  }));
  // Ready to launch: what is prepared for each business. Send all approved: live only, owner only, confirmed twice.
  app.get('/api/launch', wrap((req, res) => res.json(readiness())));
  app.get('/api/launch/sendable', wrap((req, res) => res.json(sendable())));
  app.post('/api/launch/send-all', wrap((req, res) => {
    if (sessionRole(req) !== 'boss') return res.status(403).json({ error: 'Only the owner can send.' });
    try { res.json(startSendAll(req.body || {})); } catch (err) { if (err instanceof LaunchError) return res.status(400).json({ error: err.message }); throw err; }
  }));
  app.post('/api/launch/stop', wrap((req, res) => res.json(stopSendAll())));
  // Where Andris can search: Riga's districts, Latvia's main towns (any other town can be typed), all of Latvia.
  app.get('/api/places', (req, res) => res.json({ districts: Object.keys(DISTRICTS), towns: TOWNS.map((t) => t[0]).filter((t) => t !== 'Rīga') }));
  app.get('/api/system', wrap(async (req, res) => {
    res.json({
      demoMode: isDemoMode(), demoForced: demoForced(), role: sessionRole(req), held: heldEmails(1000).length,
      ai: { available: aiAvailable(), model: MODEL, provider: PROVIDER, problem: aiProblem() },
      ledger: await ledgerStatus(),
      email: { configured: emailConfigured(), lastBriefDay: getSetting('last_brief_day') },
      mail: mailStatus(),
      briefTime: process.env.BRIEF_TIME || '08:00',
      timezone: process.env.AGENCY_TIMEZONE || 'Europe/Riga',
    });
  }));

  app.get('/api/employees', wrap((req, res) => {
    const running = runningTasks();
    const { since, until } = rangeFor('day');
    res.json(
      EMPLOYEES.map((e) => {
        const currentId = running[e.name];
        const current = currentId ? getTask(currentId) : db.prepare("SELECT * FROM tasks WHERE agent = ? AND status = 'In Progress' ORDER BY id DESC LIMIT 1").get(e.name);
        const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM tasks WHERE agent = ? GROUP BY status').all(e.name).map((r) => [r.status, r.n]));
        return {
          ...e,
          installedKit: (({ slug, version, installedOn } = {}) => (slug ? { slug, version, installedOn } : null))(kitFor(e.id) ?? undefined),
          status: current ? 'active' : 'idle',
          currentTask: current ? { task_id: current.task_id, title: current.title } : null,
          todayCompleted: db.prepare("SELECT COUNT(*) n FROM tasks WHERE agent = ? AND status = 'Completed' AND completed_at >= ? AND completed_at < ?").get(e.name, since, until).n,
          todayOutputs: db.prepare('SELECT COUNT(*) n FROM outputs WHERE agent = ? AND created_at >= ? AND created_at < ?').get(e.name, since, until).n,
          queued: counts.Queued ?? 0,
          blocked: counts.Blocked ?? 0,
        };
      }),
    );
  }));

  app.get('/api/tasks', wrap((req, res) => {
    const q = req.query;
    let since;
    let until;
    if (q.date) {
      const r = rangeFor('day', new Date(`${q.date}T12:00:00Z`));
      since = r.since;
      until = r.until;
    }
    res.json({ tasks: listTasks({ agent: q.agent, status: q.status, priority: q.priority, q: q.q, parent: q.parent, since, until, limit: q.limit }), counts: countByStatus() });
  }));
  app.post('/api/tasks', wrap((req, res) => {
    const b = req.body || {};
    res.status(201).json(createTask({ title: b.title, description: b.description, agent: b.agent, priority: b.priority, deadline: b.deadline, assignedBy: 'Boss' }));
  }));
  app.get('/api/tasks/:id', wrap((req, res) => {
    const t = getTask(req.params.id);
    if (!t) return res.status(404).json({ error: 'Not found' });
    res.json({ task: t, events: getTaskEvents(t.task_id), outputs: listOutputs({ task_id: t.task_id }), children: listTasks({ parent: t.task_id }) });
  }));
  app.patch('/api/tasks/:id', wrap((req, res) => res.json(editTask(req.params.id, req.body || {}, 'Boss'))));
  app.post('/api/tasks/:id/status', wrap((req, res) => {
    const { status, reason } = req.body || {};
    res.json(setStatus(req.params.id, status, { actor: 'Boss', blockedReason: reason, note: reason || 'Changed by the Boss' }));
  }));
  app.post('/api/tasks/:id/retry', wrap((req, res) => res.json(setStatus(req.params.id, 'Queued', { actor: 'Boss', note: 'Retry' }))));

  app.get('/api/leads', wrap((req, res) => res.json(listLeads({ status: req.query.status, q: req.query.q, limit: Number(req.query.limit) || 2000 }).filter((l) => !req.query.task || l.found_by_task === req.query.task))));
  app.patch('/api/leads/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    if (!getLead(id)) return res.status(404).json({ error: 'Not found' });
    const { status, notes } = req.body || {};
    if (status !== undefined && !LEAD_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status' });
    if (status === 'Do not contact' || status === 'Not interested') dropDemos(id);
    res.json(updateLead(id, { ...(status !== undefined ? { status } : {}), ...(notes !== undefined ? { notes: String(notes).slice(0, 1000) } : {}) }));
  }));

  app.get('/api/outputs', wrap((req, res) => res.json(listOutputs({ kind: req.query.kind, status: req.query.status, agent: req.query.agent, task_id: req.query.task }).map(withRecipient))));
  // The Boss edits a message before it goes out.
  app.patch('/api/outputs/:id', wrap((req, res) => {
    const o = getOutput(Number(req.params.id));
    if (!o) return res.status(404).json({ error: 'Not found' });
    if (![...SENDABLE, 'message', 'post'].includes(o.kind)) return res.status(400).json({ error: 'Only messages and posts can be edited here' });
    if (!['draft', 'approved'].includes(o.status)) return res.status(400).json({ error: 'It was already sent' });
    const body = String(req.body?.body ?? '').replace(/\r\n/g, '\n').trim().slice(0, 8000);
    if (!body) return res.status(400).json({ error: 'The text is empty' });
    res.json(withRecipient(editOutput(o.id, { body })));
  }));

  // Everything prepared for found businesses.
  app.get('/api/packages', wrap((req, res) => {
    const leadIds = String(req.query.leads || '').split(',').map(Number).filter(Boolean).slice(0, 200);
    const items = packageReport({ taskId: req.query.task || null, leadIds, projectId: Number(req.query.project) || null });
    res.json({
      task: req.query.task ? getTask(req.query.task) : null,
      work: req.query.task ? listTasks({ parent: req.query.task }) : [],
      items: items.map((i) => ({ ...i, email: i.email && withRecipient(i.email) })),
    });
  }));
  app.post('/api/packages', wrap((req, res) => {
    const leads = (Array.isArray(req.body?.leads) ? req.body.leads : []).map((id) => getLead(Number(id))).filter(Boolean);
    if (!leads.length) return res.status(400).json({ error: 'Choose at least one lead' });
    if (!leads.some((l) => !db.prepare("SELECT 1 FROM outputs WHERE lead_id = ? AND kind IN ('outreach','message','site') AND status != 'rejected'").get(l.id))) return res.status(400).json({ error: 'It already has its emails and demo website' });
    const p = createProject({ title: `Prepare ${leads.map((l) => l.name).join(', ').slice(0, 200)}` });
    logProject(p.id, 'Mara', 'Opened this project from the Leads list.');
    const tasks = startPackages(leads, { assignedBy: 'Boss', projectId: p.id });
    if (!tasks.length) return res.status(400).json({ error: 'It already has its emails and demo website' });
    logProject(p.id, 'Mara', `Gave the work to ${tasks.map((t) => `${t.agent} (${t.task_id})`).join(', ')}.`);
    res.status(201).json({ tasks, project: p.id });
  }));
  app.post('/api/packages/:lead/approve', wrap((req, res) => {
    const [p] = packageReport({ leadIds: [Number(req.params.lead)] });
    if (!p) return res.status(404).json({ error: 'Not found' });
    const done = [];
    for (const o of [p.site, p.email, p.message, p.followup]) if (o?.status === 'draft') { decide(o.id, 'approve'); done.push(o.kind); }
    res.json({ approved: done });
  }));

  app.get('/api/projects', wrap((req, res) => res.json(listProjects())));
  app.get('/api/projects/:id', wrap((req, res) => {
    const d = projectDetail(Number(req.params.id));
    if (!d) return res.status(404).json({ error: 'Not found' });
    res.json(d);
  }));

  // Photos: the library per kind of business, and the ones the Boss added.
  app.get('/api/photos', wrap((req, res) => {
    const group = GROUPS.includes(req.query.group) ? req.query.group : null;
    const leadId = Number(req.query.lead) || null;
    res.json({
      groups: GROUPS,
      groupOf: GROUP_OF,
      library: group ? libraryGroup(group) : null,
      videos: VIDEOS.filter((v) => !group || v.group === group || (group === 'restaurant' && ['restaurant', 'pasta', 'pizza', 'burger', 'asian', 'kebab'].includes(v.group)) || (group === 'fastfood' && ['pizza', 'burger', 'kebab'].includes(v.group))),
      added: leadId ? addedPhotos({ leadId }) : group ? addedPhotos({ group }) : db.prepare("SELECT m.id, m.token, m.role, m.alt, m.source, m.licence, m.lead_id, m.group_key, m.url, m.created_at, l.name AS lead_name FROM media m LEFT JOIN leads l ON l.id = m.lead_id WHERE m.kind = 'photo' ORDER BY m.id DESC LIMIT 300").all().map((r) => ({ ...r, src: mediaSrc(r) })),
    });
  }));
  app.post('/api/photos', wrap((req, res) => {
    const b = req.body || {};
    const leadId = Number(b.leadId) || null;
    if (leadId && !getLead(leadId)) return res.status(400).json({ error: 'Unknown business' });
    if (!leadId && !GROUPS.includes(b.group)) return res.status(400).json({ error: 'Choose a business or a kind of business' });
    try { res.status(201).json({ id: addPhoto({ ...b, leadId, group: leadId ? null : b.group }) }); } catch (err) { res.status(400).json({ error: err.message }); }
  }));
  app.delete('/api/photos/:id', wrap((req, res) => res.json({ removed: removePhoto(Number(req.params.id)) })));
  app.post('/api/photos/library/:id', wrap((req, res) => res.json({ changed: hideLibraryPhoto(String(req.params.id).replace(/[^0-9a-z-]/g, ''), Boolean(req.body?.hide)) })));

  // What the Boss knows about a business, for the agents to use.
  app.get('/api/leads/:id/details', wrap((req, res) => {
    const l = getLead(Number(req.params.id));
    if (!l) return res.status(404).json({ error: 'Not found' });
    res.json({ lead: l, details: getDetails(l.id), photos: addedPhotos({ leadId: l.id }) });
  }));
  app.put('/api/leads/:id/details', wrap((req, res) => {
    const l = getLead(Number(req.params.id));
    if (!l) return res.status(404).json({ error: 'Not found' });
    try { res.json(saveDetails(l.id, req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); }
  }));

  // Workspaces: the client's own project, built only after the Boss approves.
  app.get('/api/workspaces', wrap((req, res) => res.json(listWorkspaces())));
  app.post('/api/workspaces', wrap((req, res) => res.status(201).json(ensureWorkspace(Number(req.body?.leadId)))));
  app.get('/api/workspaces/:id', wrap((req, res) => {
    const w = getWorkspace(Number(req.params.id));
    if (!w) return res.status(404).json({ error: 'Not found' });
    res.json(w);
  }));
  app.put('/api/workspaces/:id', wrap((req, res) => res.json(updateWorkspace(Number(req.params.id), req.body || {}))));
  // Reset a workspace after a test: see what goes, then clear it (only with the word RESET).
  app.get('/api/workspaces/:id/reset', wrap((req, res) => { try { res.json(resetPreview(Number(req.params.id))); } catch (err) { if (err instanceof ResetError) return res.status(400).json({ error: err.message }); throw err; } }));
  app.post('/api/workspaces/:id/reset', wrap((req, res) => { try { res.json(resetWorkspace(Number(req.params.id), { confirm: String(req.body?.confirm || '') })); } catch (err) { if (err instanceof ResetError) return res.status(400).json({ error: err.message }); throw err; } }));
  app.get('/api/workspaces/:id/plans', wrap((req, res) => res.json(plansOf(Number(req.params.id)))));
  app.put('/api/workspaces/:id/plan', wrap((req, res) => { try { res.json(setPlan(Number(req.params.id), req.body || {})); } catch (err) { if (err instanceof PlanError) return res.status(400).json({ error: err.message }); throw err; } }));
  app.post('/api/workspaces/:id/quotes/:qid', wrap((req, res) => { try { res.json(writeQuote(Number(req.params.id), req.params.qid, req.body || {})); } catch (err) { if (err instanceof PlanError) return res.status(400).json({ error: err.message }); throw err; } }));
  app.get('/api/workspaces/:id/client-login', wrap((req, res) => res.json({ login: clientLoginInfo(Number(req.params.id)), suggestedEmail: suggestedLoginEmail(Number(req.params.id)) })));
  // Makes the login (or a new password) and, unless told not to, emails it to the client straight away.
  app.post('/api/workspaces/:id/client-login', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const made = createClientLogin(id, req.body?.email);
    if (req.body?.send === false) return res.json(made);
    try { res.json({ ...made, emailed: await emailClientLogin(id, made) }); } catch (err) { res.json({ ...made, emailError: err.message }); }
  }));
  app.put('/api/workspaces/:id/client-login', wrap((req, res) => {
    const id = Number(req.params.id);
    if (typeof req.body?.email === 'string') return res.json(setClientEmail(id, req.body.email));
    res.json(setClientLogin(id, Boolean(req.body?.on)));
  }));
  app.post('/api/workspaces/:id/message', wrap((req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Write something first' });
    say(Number(req.params.id), 'Boss', text, req.body?.toClient ? 'client' : 'team');
    res.json(getWorkspace(Number(req.params.id)));
  }));
  app.post('/api/workspaces/:id/plan', wrap(async (req, res) => res.json(await proposePlan(Number(req.params.id)))));
  app.post('/api/workspaces/:id/approve', wrap((req, res) => res.json(approveBuild(Number(req.params.id)))));
  app.post('/api/workspaces/:id/final', wrap((req, res) => res.json(finalTouch(Number(req.params.id)))));
  // Publishing also writes the "your website is finished" email, which waits in Approvals.
  app.post('/api/workspaces/:id/publish', wrap((req, res) => {
    const w = publishWorkspace(Number(req.params.id));
    const mail = draftFinishedMessage(w.id);
    if (mail) say(w.id, 'Janis', 'I wrote the "your website is finished" email. It waits in Approvals for you.');
    res.json(w);
  }));
  // The QR code for the client's menu (a table number makes a code for that table).
  app.get('/api/workspaces/:id/qr.svg', wrap(async (req, res) => {
    const w = getWorkspace(Number(req.params.id));
    if (!w?.extra?.slug) return res.status(404).json({ error: 'Build it first' });
    const t = String(req.query.t || '').replace(/\D/g, '').slice(0, 4);
    const url = `${(process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '')}/sites/${w.extra.slug}/menu.html${t ? `?t=${t}` : ''}`;
    res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } }));
  }));
  app.get('/api/orders', wrap((req, res) => res.json(listOrders(req.query.site))));
  app.post('/api/orders/:id/status', wrap((req, res) => res.json(setOrderStatus(Number(req.params.id), req.body?.status))));

  app.get('/api/websites', wrap((req, res) => res.json(listWebsites())));
  app.put('/api/websites/:id', wrap((req, res) => res.json(editWebsite(Number(req.params.id), req.body || {}))));
  app.post('/api/websites/:id/:action', wrap(async (req, res) => {
    const o = getOutput(Number(req.params.id));
    if (!o || o.kind !== 'site') return res.status(404).json({ error: 'Not found' });
    if (req.params.action === 'offline') return res.json({ changed: takeOffline(o.client_slug) });
    if (req.params.action === 'online') return res.json(putOnline(o.id));
    if (req.params.action === 'rebuild') return res.json(await rebuildWebsite(o.id, req.body || {}));
    return res.status(404).json({ error: 'Not found' });
  }));

  app.get('/api/mail', wrap((req, res) => res.json({ mail: mailbook(), status: mailStatus() })));
  app.post('/api/mail/check', wrap(async (req, res) => {
    if (!mailStatus().configured) return res.status(400).json({ error: 'Email is not set up here.' });
    await refreshMailStatus();
    try { res.json({ new: await collectReplies() }); } catch (err) { res.status(502).json({ error: `Could not read replies: ${err.message}` }); }
  }));

  // The Google Sheet, read live.
  app.get('/api/sheet/:tab', wrap(async (req, res) => {
    const title = { ledger: LEDGER_TAB, projects: PROJECTS_TAB, mail: MAIL_TAB, websites: SITES_TAB }[req.params.tab];
    const sheets = await import('../bridges/sheets.js');
    if (!title) return res.status(404).json({ error: 'Not found' });
    if (!sheets.sheetsConfigured()) return res.status(400).json({ error: 'The Google Sheet is not linked here.' });
    await syncTabs();
    try { res.json({ title, problem: tabsProblem(), ...(await sheets.readTab(title)) }); } catch (err) { res.status(502).json({ error: `Google Sheets: ${err.message}` }); }
  }));
  app.post('/api/outputs/:id/send', wrap(async (req, res) => {
    // Live, an email to a business goes out only after the Boss confirmed twice (the second time by typing SEND).
    if (!isDemoMode() && req.body?.confirm !== 'SEND') return res.status(400).json({ error: 'Confirm twice before sending: type SEND the second time.' });
    const r = await sendOutput(Number(req.params.id));
    refreshMailStatus().catch(() => {});
    res.json(r);
  }));
  app.post('/api/outputs/:id/decide', wrap((req, res) => {
    const { action, comment } = req.body || {};
    res.json(decide(Number(req.params.id), action, comment));
  }));

  app.get('/api/bookings', wrap((req, res) => res.json(listAllBookings().filter((b) => !req.query.site || b.client_slug === req.query.site))));
  app.post('/api/bookings/:id/decide', wrap(async (req, res) => {
    try { res.json(await decideBooking(bookingById(req.params.id), String(req.body?.action || ''), req.body?.note, 'boss')); }
    catch (err) { if (err instanceof BookingError) return res.status(err.status).json({ error: err.message }); throw err; }
  }));

  app.get('/api/reports', wrap((req, res) => res.json(agencyReport(req.query.period === 'week' ? 'week' : 'day'))));
  app.get('/api/reports/export.csv', wrap((req, res) => {
    const rep = agencyReport(req.query.period === 'week' ? 'week' : 'day');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="opensign-report-${rep.period}-${rep.label.replace(/\s+/g, '_')}.csv"`);
    res.send('﻿' + reportCsv(rep));
  }));

  app.get('/api/brief/preview', wrap((req, res) => res.type('html').send(buildBriefFromDb().html)));
  app.post('/api/brief/send', wrap(async (req, res) => res.json(await sendDailyBrief({ actor: 'Boss' }))));

  app.get('/api/chat/:thread', wrap((req, res) => {
    const t = req.params.thread;
    if (t !== 'mara' && !findEmployee(t)) return res.status(404).json({ error: 'Unknown thread' });
    res.json(getChatHistory(t, 200));
  }));
  app.post('/api/chat/:thread', wrap(async (req, res) => {
    const msg = String(req.body?.message || '').trim();
    if (!msg) return res.status(400).json({ error: 'Message required' });
    res.json(await chat(req.params.thread, msg.slice(0, 4000)));
  }));

  // Start fresh: see what stays and goes, then delete (only with the word DELETE).
  app.get('/api/fresh', wrap((req, res) => res.json(freshPreview())));
  app.post('/api/fresh', wrap(async (req, res) => {
    try {
      const r = startFresh({ keepIds: req.body?.keep, clearChat: req.body?.clearChat === true, confirm: String(req.body?.confirm || '') });
      const sheet = await rewriteLedger().catch((err) => `the Google Sheet was not updated: ${err.message}`);
      res.json({ ...r, sheet });
    } catch (err) {
      if (err instanceof FreshError) return res.status(400).json({ error: err.message });
      throw err;
    }
  }));
  app.get('/api/settings', wrap((req, res) => res.json({
    boss_name: getSetting('boss_name', ''),
    boss_tone: getSetting('boss_tone', ''),
    outreach_language: getSetting('outreach_language', 'English'),
  })));
  app.put('/api/settings', wrap((req, res) => {
    for (const k of ['boss_name', 'boss_tone', 'outreach_language']) {
      if (req.body?.[k] !== undefined) setSetting(k, String(req.body[k]).slice(0, 5000));
    }
    res.json({ ok: true });
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // Never show a stack trace or file paths to a visitor.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong' : 'Bad request' });
  });
  return app;
}
