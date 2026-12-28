// Client email: sends one approved message per Boss click, and turns replies into tasks for Janis.
import { readProfile } from '../security/crypto.js';
import { db, nowIso, tx } from '../db/index.js';
import { callMailScript, mailScriptConfigured, sendMail } from '../bridges/email.js';
import { getLead, getOutput, setOutputStatus, updateLead } from '../db/records.js';
import { createTask } from './tasks.js';
import { isDemoMode, logHeld, reservedAddress } from './demo.js';
import { dropDemos } from './websites.js';

export class MailError extends Error {}

export const SENDABLE = ['outreach', 'followup', 'reply', 'demo_message', 'finished_message'];
const NO_CONTACT = ['Do not contact', 'Not interested', 'Bad email'];
const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;

/** Who this output would go to, or why it can't be sent by email. */
export function recipientFor(o) {
  if (!SENDABLE.includes(o.kind)) return { to: null, why: 'not an email' };
  const lead = o.lead_id ? getLead(o.lead_id) : null;
  if (!lead) return { to: null, why: 'no lead is linked to it' };
  // The finished email goes to the client's own address (their profile, else their login), else the business's.
  const login = o.kind === 'finished_message' ? db.prepare('SELECT a.email, a.profile FROM client_accounts a JOIN workspaces w ON w.id = a.workspace_id WHERE w.lead_id = ? AND a.disabled = 0 ORDER BY w.id DESC LIMIT 1').get(lead.id) : null;
  let mine = null;
  mine = login ? readProfile(login.profile)?.contactEmail || login.email : null;
  const to = String(mine || lead.email || '').trim();
  if (!ADDRESS.test(to)) return { to: null, why: 'the lead has no single valid email address' };
  if (NO_CONTACT.includes(lead.status) && !(o.kind === 'reply' && lead.status === 'Not interested')) return { to: null, why: `the lead is marked "${lead.status}"` };
  return { to, why: null, lead };
}

export function parseMessage(o, lead) {
  const m = /^Subject:[ \t]*([^\n]*)\n+([\s\S]*)$/.exec(String(o.body || '').replace(/\r\n/g, '\n'));
  const subject = (m ? m[1] : '').trim() || `A question for ${lead.name}`;
  const text = (m ? m[2] : o.body || '').trim();
  return { subject, text };
}

/** Send one approved output. Safe to press twice: the mail script never sends the same key again. */
export async function sendOutput(id) {
  if (!mailScriptConfigured()) throw new MailError('Email sending is not set up.');
  const o = getOutput(id);
  if (!o) throw new MailError(`Output ${id} not found.`);
  if (o.status !== 'approved') throw new MailError(o.status === 'sent' ? 'This was already sent.' : 'Approve it first.');
  const { to, why, lead } = recipientFor(o);
  if (!to) throw new MailError(`It can't be emailed: ${why}.`);
  const { subject, text } = parseMessage(o, lead);
  if (!text) throw new MailError('The message is empty.');
  if (/\[[^\]]*(confirm with owner|your name)[^\]]*\]/i.test(text)) throw new MailError('It still has a placeholder in [brackets]. Send it back first.');
  if (/OpenSign Studio/i.test(text)) throw new MailError('It still uses the old company name. Send it back first.');
  if (/https?:\/\/localhost/i.test(text)) throw new MailError('Its demo link only works on this PC. Prepare it on the hosted site.');
  const slug = /\/sites\/([a-z0-9-]+)/.exec(text)?.[1];
  if (slug && !db.prepare("SELECT 1 FROM outputs WHERE kind = 'site' AND client_slug = ? AND status IN ('approved','published') LIMIT 1").get(slug)) throw new MailError('Approve its demo website first, or the link in this email will not open.');
  if (o.kind === 'followup') {
    const first = db.prepare("SELECT s.* FROM sent_messages s JOIN outputs o2 ON o2.id = s.output_id WHERE s.lead_id = ? AND o2.kind = 'outreach' ORDER BY s.test, s.id DESC LIMIT 1").get(lead.id);
    if (!first) throw new MailError('Send the first email before the follow-up.');
    if (!first.test && Date.now() - Date.parse(first.sent_at) < 3 * 864e5) throw new MailError(`Wait until ${new Date(Date.parse(first.sent_at) + 3 * 864e5).toISOString().slice(0, 10)}: 3 days after the first email.`);
    if (first.test && status?.live) throw new MailError('The first email only went to you as a test. Send it for real first.');
    if (db.prepare('SELECT 1 FROM received_messages WHERE lead_id = ? AND test = 0').get(lead.id)) throw new MailError('They already replied, so no follow-up is needed.');
  }
  if (o.kind === 'outreach') {
    if (/(don['’]?t|do not|doesn['’]?t|does not) (currently )?have (a|any) website|missing a website|without a website/i.test(text)) throw new MailError('It says the business has no website, which we have not confirmed. Send it back first.');
    if (db.prepare("SELECT 1 FROM sent_messages s JOIN outputs o2 ON o2.id = s.output_id WHERE s.lead_id = ? AND o2.kind = 'outreach' AND s.test = 0 LIMIT 1").get(lead.id)) throw new MailError('This business already got a first message.');
  }
  const last = db.prepare('SELECT thread_id FROM sent_messages WHERE lead_id = ? AND test = 0 ORDER BY id DESC LIMIT 1').get(lead.id);
  // Demo mode (or a made-up address): held like a test send (it stays approved); nothing reaches anyone.
  if (isDemoMode() || reservedAddress(to)) {
    logHeld({ kind: o.kind, to, subject, ref: String(id) });
    db.prepare('INSERT INTO sent_messages(output_id, lead_id, to_addr, thread_id, message_id, test, sent_at) VALUES(?,?,?,?,?,1,?) ON CONFLICT(output_id) DO UPDATE SET to_addr = excluded.to_addr, test = 1, sent_at = excluded.sent_at').run(id, lead.id, to, null, null, nowIso());
    return { to, test: true, held: true };
  }
  const r = await callMailScript('send', { key: id, to, subject, text, threadId: o.kind === 'reply' ? last?.thread_id : undefined });
  tx(() => {
    db.prepare('INSERT INTO sent_messages(output_id, lead_id, to_addr, thread_id, message_id, test, sent_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(output_id) DO UPDATE SET to_addr = excluded.to_addr, thread_id = excluded.thread_id, message_id = excluded.message_id, test = excluded.test, sent_at = excluded.sent_at').run(id, lead.id, r.to, r.threadId, r.messageId, r.test ? 1 : 0, nowIso());
    // A test goes to the Boss: the message stays approved, ready to send for real.
    if (r.test) return;
    setOutputStatus(id, 'sent');
    updateLead(lead.id, { status: o.kind === 'demo_message' ? 'Demo sent' : lead.status === 'Approved to send' || lead.status === 'Draft ready' ? 'Contacted' : lead.status });
  });
  return { to: r.to, test: r.test };
}

/**
 * One email straight to a client, not from the approvals queue (for example their login). Hosted, it goes
 * through the Google script, so its test mode and daily limit apply; on a PC, through Gmail.
 */
export async function sendDirect({ to, subject, text }) {
  if (!ADDRESS.test(String(to || ''))) throw new MailError('That email address does not look right.');
  if (isDemoMode() || reservedAddress(to)) { logHeld({ kind: 'client-login', to, subject }); return { to, test: true, held: true }; }
  if (mailScriptConfigured()) {
    // The script never sends one key twice; each login email gets its own.
    // direct: the script sends it to this address even in its test mode (the Boss asked for this email).
    const r = await callMailScript('send', { key: `9${Date.now()}`, to, subject, text, direct: true });
    return { to: r.to, test: Boolean(r.test) };
  }
  if (!process.env.MAIL_WEBHOOK_URL && process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    const r = await sendMail({ to, subject, text });
    return { to: r.accepted?.[0] || to, test: false };
  }
  throw new MailError('Email sending is not set up.');
}

/** The new part of a reply, without the quoted history underneath. */
export function newText(body) {
  const lines = String(body || '').replace(/\r\n/g, '\n').split('\n');
  const cut = lines.findIndex((l, i) => i > 0 && (/^>/.test(l) || /^(On|Am|El|Le) .*(wrote|schrieb).*:?\s*$/i.test(l) || /^-{2,}\s*(Original|Forwarded)/i.test(l) || /rakstīja:\s*$|написал.*:\s*$/i.test(l) || (/^On .+/.test(l) && /wrote:\s*$/.test(lines[i + 1] || ''))));
  return (cut > 0 ? lines.slice(0, cut) : lines).join('\n').trim().slice(0, 4000);
}

const OPT_OUT = /^\W*(no,? thanks?( you)?|no thank you|unsubscribe|stop|remove me|nē,? paldies|нет,? спасибо)\W*$/i;

/** Fetch replies and hand each new one to Janis once. */
export async function collectReplies() {
  if (!mailScriptConfigured() || !db.prepare('SELECT 1 FROM sent_messages LIMIT 1').get()) return 0;
  const { replies = [] } = await callMailScript('replies');
  let n = 0;
  for (const r of replies) {
    if (db.prepare('SELECT 1 FROM received_messages WHERE message_id = ?').get(r.messageId)) continue;
    const sent = db.prepare('SELECT * FROM sent_messages WHERE thread_id = ? ORDER BY id DESC LIMIT 1').get(r.threadId);
    const lead = sent && getLead(sent.lead_id);
    if (!lead) continue;
    const text = newText(r.text);
    const save = (taskId) => db.prepare('INSERT INTO received_messages(message_id, thread_id, lead_id, from_addr, body, test, task_id, received_at) VALUES(?,?,?,?,?,?,?,?)').run(r.messageId, r.threadId, lead.id, String(r.from).slice(0, 200), text, sent.test, taskId, r.at);
    if (/mailer-daemon|postmaster/i.test(r.from)) {
      save(null);
      if (!sent.test) updateLead(lead.id, { status: 'Bad email', notes: 'The email address bounced.' });
      continue;
    }
    if (OPT_OUT.test(text.split('\n').find((l) => l.trim()) || '')) {
      save(null);
      if (!sent.test) updateLead(lead.id, { status: 'Do not contact', notes: 'Asked not to be contacted.' });
      if (!sent.test) dropDemos(lead.id);
      continue;
    }
    const task = createTask({
      title: `${sent.test ? '[TEST] ' : ''}Reply from ${lead.name}`,
      description: `Email reply received ${r.at.slice(0, 16).replace('T', ' ')} UTC.\nREPLY:\n${text}`,
      agent: 'Janis',
      priority: 'High',
      assignedBy: 'Inbox',
      leadId: lead.id,
    });
    save(task.task_id);
    n++;
  }
  return n;
}

/** Earlier emails with this lead, oldest first, for Janis. */
export function conversation(leadId) {
  const out = db.prepare('SELECT s.sent_at AS at, o.body FROM sent_messages s JOIN outputs o ON o.id = s.output_id WHERE s.lead_id = ?').all(leadId).map((m) => ({ at: m.at, who: 'US', body: m.body }));
  const inn = db.prepare('SELECT received_at AS at, body FROM received_messages WHERE lead_id = ?').all(leadId).map((m) => ({ at: m.at, who: 'OWNER', body: m.body }));
  return [...out, ...inn].sort((a, b) => a.at.localeCompare(b.at)).slice(-8).map((m) => `${m.who}: ${String(m.body).slice(0, 1200)}`).join('\n---\n');
}

let status = null;
export const mailStatus = () => ({ configured: mailScriptConfigured(), ...(status || {}) });
export async function refreshMailStatus() {
  if (!mailScriptConfigured()) return;
  try {
    const s = await callMailScript('status');
    status = typeof s.live === 'boolean' ? { live: s.live, limit: s.limit, sentToday: s.sentToday, from: s.from || null, problem: null } : { problem: 'The Google script is the old version: paste the new one and deploy it.' };
  } catch (err) {
    status = { problem: err.message };
  }
}
