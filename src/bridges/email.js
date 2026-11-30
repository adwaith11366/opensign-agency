// Email bridge: sends mail through Gmail SMTP with an app password.
// The app password is created by the account owner at myaccount.google.com/apppasswords.

import nodemailer from 'nodemailer';

/** Email works through the Apps Script (hosted) or Gmail SMTP (on a PC). */
export function emailConfigured() {
  return Boolean((process.env.MAIL_WEBHOOK_URL && process.env.MAIL_WEBHOOK_SECRET) || (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD));
}

export const mailScriptConfigured = () => Boolean(process.env.MAIL_WEBHOOK_URL && process.env.MAIL_WEBHOOK_SECRET);

/** Call the Google Apps Script. action: undefined (brief), 'send', 'replies' or 'status'. */
export async function callMailScript(action, payload = {}) {
  const res = await fetch(process.env.MAIL_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, action, secret: process.env.MAIL_WEBHOOK_SECRET }),
    signal: AbortSignal.timeout(60000),
  });
  const out = await res.json().catch(() => ({ error: `the mail script answered HTTP ${res.status} without JSON` }));
  if (!out.ok) throw new Error(out.error || 'the mail script refused the message');
  return out;
}

async function sendByScript(brief) {
  const out = await callMailScript(undefined, brief);
  return { messageId: null, accepted: [out.to] };
}

let transport;
function getTransport() {
  if (transport) return transport;
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    throw new Error('GMAIL_USER and GMAIL_APP_PASSWORD must be set in .env (see docs/google-setup.md).');
  }
  transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass: pass.replace(/\s+/g, '') },
  });
  return transport;
}

export async function sendMail({ to, subject, html, text }) {
  if (process.env.MAIL_WEBHOOK_URL) return sendByScript({ subject, html, text });
  const from = `"Mara at OpenSign AI" <${process.env.GMAIL_USER}>`;
  const info = await getTransport().sendMail({
    from,
    to: to || process.env.BRIEF_TO || process.env.GMAIL_USER,
    subject,
    html,
    text,
  });
  return { messageId: info.messageId, accepted: info.accepted };
}
