// Ready to launch, and Send all approved. Everything the agency prepared for each business while in demo mode
// (demo website, chatbot, first email, follow-up), whether it is ready, and, once the agency is live, sending the
// approved emails in one go: only emails the Boss approved, after two confirmations, at a steady pace within the
// email service's daily limit. What does not fit today waits for tomorrow; the Boss can stop it at any time.

import { db, nowIso } from '../db/index.js';
import { getLead } from '../db/records.js';
import { isDemoMode } from './demo.js';
import { recipientFor, sendOutput, mailStatus } from './mailbox.js';

export class LaunchError extends Error {}

db.exec(`CREATE TABLE IF NOT EXISTS send_queue (
  output_id INTEGER PRIMARY KEY, queued_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', note TEXT, done_at TEXT
)`);

const EMAILS = ['outreach', 'demo_message', 'followup', 'finished_message', 'reply'];
const latest = (leadId, kinds) => db.prepare(`SELECT * FROM outputs WHERE lead_id = ? AND kind IN (${kinds.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 1`).get(leadId, ...kinds) ?? null;
const sentRow = (id) => db.prepare('SELECT test FROM sent_messages WHERE output_id = ?').get(id);
const queued = (id) => db.prepare('SELECT status FROM send_queue WHERE output_id = ?').get(id)?.status;

/** An email's state for the Boss: none, waiting (for approval), approved, held (in demo mode), queued, sent. */
function emailState(o) {
  if (!o) return 'none';
  if (o.status === 'sent') return 'sent';
  if (o.status === 'draft') return 'waiting';
  if (o.status !== 'approved') return o.status;
  if (queued(o.id) === 'queued') return 'queued';
  return sentRow(o.id)?.test ? 'held' : 'approved';
}
const SITE_OK = ['approved', 'published'];

/** Every business the agency prepared something for, with what is ready and what is missing. */
export function readiness() {
  const leads = db.prepare(`SELECT DISTINCT lead_id FROM outputs WHERE lead_id IS NOT NULL AND kind IN ('site','outreach','demo_message','followup')`).all()
    .map((r) => getLead(r.lead_id)).filter((l) => l && l.source !== 'demo' && !['Dismissed', 'Do not contact', 'Not interested'].includes(l.status));
  const rows = leads.map((l) => {
    const site = latest(l.id, ['site']);
    const bot = latest(l.id, ['chatbot']);
    const first = latest(l.id, ['outreach', 'demo_message']);
    const follow = latest(l.id, ['followup']);
    const firstState = emailState(first);
    const to = first ? recipientFor(first) : { to: null, why: 'no first email yet' };
    const missing = [];
    if (!site) missing.push('demo website not made yet');
    else if (!SITE_OK.includes(site.status)) missing.push('demo website waiting for your approval');
    if (firstState === 'none') missing.push('first email not written yet');
    else if (firstState === 'waiting') missing.push('first email waiting for your approval');
    if (first && !to.to) missing.push(`first email cannot be sent: ${to.why}`);
    return {
      lead: { id: l.id, name: l.name, city: l.city || null, status: l.status },
      site: site ? { status: site.status, path: site.path } : null,
      chatbot: bot ? bot.status : null,
      first: first ? { id: first.id, kind: first.kind, state: firstState, title: first.title } : null,
      followup: follow ? { id: follow.id, state: emailState(follow) } : null,
      to: to.to || null,
      ready: missing.length === 0 && ['approved', 'held', 'queued', 'sent'].includes(firstState),
      missing,
    };
  }).sort((a, b) => Number(b.ready) - Number(a.ready) || a.lead.name.localeCompare(b.lead.name));
  return {
    rows,
    totals: { ready: rows.filter((r) => r.ready).length, waiting: rows.filter((r) => !r.ready).length },
    demoMode: isDemoMode(),
    mail: mailStatus(),
    queue: queueStatus(),
  };
}

/** The approved emails that "Send all approved" would send now: who gets what. */
export function sendable() {
  return db.prepare(`SELECT * FROM outputs WHERE status = 'approved' AND kind IN (${EMAILS.map(() => '?').join(',')}) ORDER BY id`).all(...EMAILS)
    .filter((o) => queued(o.id) !== 'queued' && !(sentRow(o.id) && !sentRow(o.id).test) && getLead(o.lead_id)?.source !== 'demo')
    .map((o) => ({ id: o.id, kind: o.kind, title: o.title, to: recipientFor(o).to, why: recipientFor(o).why }))
    .filter((x) => x.to);
}

/**
 * Starts sending every approved email. Only when live, and only with the second confirmation: the word SEND and
 * the number of emails the Boss saw (so a list that changed meanwhile is not sent by mistake).
 */
export function startSendAll({ confirm, count } = {}) {
  if (isDemoMode()) throw new LaunchError('The agency is in demo mode: nothing is sent. Start the agency live first.');
  const list = sendable();
  if (confirm !== 'SEND') throw new LaunchError('Type SEND to confirm.');
  if (Number(count) !== list.length) throw new LaunchError(`The list changed: there are now ${list.length} emails to send. Look at it again.`);
  if (!list.length) throw new LaunchError('There are no approved emails to send.');
  if (mailStatus().live === false) throw new LaunchError('Your Gmail script is still in test mode: every email would go to you, not to the businesses. Set LIVE = true in the script and deploy it, then try again.');
  const now = nowIso();
  for (const x of list) db.prepare("INSERT INTO send_queue(output_id, queued_at, status) VALUES(?,?,'queued') ON CONFLICT(output_id) DO UPDATE SET status = 'queued', queued_at = excluded.queued_at, note = NULL, done_at = NULL").run(x.id, now);
  queueMicrotask(() => processQueue().catch(() => {}));
  return queueStatus();
}

/** Stops it: emails not sent yet stay approved, out of the queue. */
export function stopSendAll() {
  const n = db.prepare("DELETE FROM send_queue WHERE status = 'queued'").run().changes;
  return { stopped: Number(n), ...queueStatus() };
}

export function queueStatus() {
  const c = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM send_queue GROUP BY status').all().map((r) => [r.status, r.n]));
  const notes = db.prepare("SELECT q.output_id, q.status, q.note, o.title FROM send_queue q JOIN outputs o ON o.id = q.output_id WHERE q.status IN ('skipped','failed') ORDER BY q.done_at DESC LIMIT 20").all();
  return { queued: c.queued || 0, sent: c.sent || 0, skipped: (c.skipped || 0) + (c.failed || 0), notes, waitingForTomorrow: Boolean(c.queued && pausedForToday) };
}

let running = false;
let pausedForToday = null;
const PAUSE_MS = Number(process.env.SEND_PAUSE_MS ?? 3000);

/** Sends what is queued, one by one, until done, the daily limit is reached, or demo mode comes back on. */
export async function processQueue() {
  if (running || isDemoMode()) return 0;
  if (pausedForToday === new Date().toISOString().slice(0, 10)) return 0;
  running = true;
  let n = 0;
  try {
    for (;;) {
      if (isDemoMode()) break;
      const next = db.prepare("SELECT output_id FROM send_queue WHERE status = 'queued' ORDER BY queued_at, output_id LIMIT 1").get();
      if (!next) break;
      try {
        const r = await sendOutput(next.output_id);
        // Still a test copy (the Gmail script was switched back to test mode): it went to the Boss, not the business.
        if (r.test) db.prepare("UPDATE send_queue SET status = 'skipped', note = ?, done_at = ? WHERE output_id = ?").run('Went to you as a test: the Gmail script is in test mode.', nowIso(), next.output_id);
        else { db.prepare("UPDATE send_queue SET status = 'sent', done_at = ? WHERE output_id = ?").run(nowIso(), next.output_id); n++; }
      } catch (err) {
        // The daily limit: the rest waits for tomorrow (checked again every few minutes).
        if (/daily limit/i.test(err.message)) { pausedForToday = new Date().toISOString().slice(0, 10); break; }
        db.prepare("UPDATE send_queue SET status = 'skipped', note = ?, done_at = ? WHERE output_id = ?").run(String(err.message).slice(0, 300), nowIso(), next.output_id);
      }
      if (PAUSE_MS) await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
  } finally {
    running = false;
  }
  return n;
}
