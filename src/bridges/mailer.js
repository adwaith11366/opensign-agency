// Automatic emails (booking requests, confirmations, domain news) through a proper email service.
// Brevo (an EU email service) when BREVO_API_KEY is set: made for this, with real daily volumes.
// Until then the agency's Gmail sends them (its script's daily limit applies, so only for testing).
// MAIL_FROM_EMAIL must be a sender address verified in Brevo; MAIL_FROM_NAME is the name people see.

import { randomBytes } from 'node:crypto';
import { db, nowIso } from '../db/index.js';
import { callMailScript, mailScriptConfigured, sendMail } from './email.js';
import { isDemoMode, logHeld, reservedAddress } from '../workflow/demo.js';

export class MailerError extends Error {}

const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;
export const mailerProvider = () => (process.env.BREVO_API_KEY ? 'brevo' : mailScriptConfigured() ? 'gmail-script' : process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD ? 'gmail' : null);

db.exec(`CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, to_addr TEXT NOT NULL, subject TEXT NOT NULL,
  provider TEXT, status TEXT NOT NULL, error TEXT, ref TEXT, created_at TEXT NOT NULL
)`);

const html = (text) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1c2430;max-width:560px">${String(text)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/(https:\/\/[^\s]+)/g, '<a href="$1" style="color:#0a6c96">$1</a>')
  .split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>`;

/**
 * Sends one email and keeps a record of it (address, subject and result; not the text).
 * kind: what it is for (booking-request, booking-confirmed, ...); ref: what it belongs to (a booking reference).
 */
export async function sendEmail({ to, toName = '', subject, text, replyTo = null, kind = 'email', ref = null }) {
  const addr = String(to || '').trim();
  if (!ADDRESS.test(addr)) throw new MailerError('That email address does not look right.');
  // Demo mode: nothing leaves the agency; the email is noted as held.
  if (isDemoMode() || reservedAddress(addr)) { logHeld({ kind, to: addr, subject, ref }); return { provider: 'demo', held: true }; }
  const provider = mailerProvider();
  const log = (status, error = null) => db.prepare('INSERT INTO email_log(kind, to_addr, subject, provider, status, error, ref, created_at) VALUES(?,?,?,?,?,?,?,?)').run(kind, addr, String(subject).slice(0, 200), provider, status, error, ref, nowIso());
  if (!provider) { log('not-sent', 'no email service set up'); throw new MailerError('Email sending is not set up.'); }
  try {
    if (provider === 'brevo') {
      const from = process.env.MAIL_FROM_EMAIL;
      if (!ADDRESS.test(from || '')) throw new MailerError('Set MAIL_FROM_EMAIL to a sender address verified in Brevo.');
      const res = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: process.env.MAIL_FROM_NAME || 'OpenSign AI', email: from },
          to: [{ email: addr, ...(toName ? { name: String(toName).slice(0, 80) } : {}) }],
          ...(replyTo && ADDRESS.test(replyTo) ? { replyTo: { email: replyTo } } : {}),
          subject: String(subject).slice(0, 200),
          textContent: text,
          htmlContent: html(text),
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new MailerError(`Brevo refused the email (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
    } else if (provider === 'gmail-script') {
      // Through the agency's Gmail script, straight to the address (not its test inbox). Its daily limit applies.
      await callMailScript('send', { key: `7${Date.now()}${randomBytes(2).readUInt16BE(0)}`, to: addr, subject, text, direct: true });
    } else {
      await sendMail({ to: addr, subject, text, html: html(text) });
    }
    log('sent');
    return { provider };
  } catch (err) {
    log('failed', String(err.message).slice(0, 300));
    throw err instanceof MailerError ? err : new MailerError(err.message);
  }
}
