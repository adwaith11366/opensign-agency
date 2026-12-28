// Two-step login for the owner, the guest login and each client: an authenticator app's 6-digit code after the
// password. The secret is stored encrypted (AES-256-GCM, see crypto.js); a code is accepted only once.

import QRCode from 'qrcode';
import { db, getSetting, setSetting } from '../db/index.js';
import { decrypt, encrypt } from './crypto.js';
import { newSecret, otpauthUrl, verifyCode } from './totp.js';

if (!db.prepare("SELECT 1 FROM pragma_table_info('client_accounts') WHERE name = 'mfa'").get()) db.exec('ALTER TABLE client_accounts ADD COLUMN mfa TEXT');

// subject: 'owner', 'guest', or a client account id (a number).
const isClient = (s) => Number.isInteger(s);
function read(subject) {
  const raw = isClient(subject) ? db.prepare('SELECT mfa FROM client_accounts WHERE id = ?').get(subject)?.mfa : getSetting(`mfa:${subject}`, null);
  if (!raw) return null;
  try { return JSON.parse(decrypt(raw, 'mfa')); } catch { return null; }
}
function write(subject, value) {
  const raw = value ? encrypt(JSON.stringify(value), 'mfa') : null;
  if (isClient(subject)) db.prepare('UPDATE client_accounts SET mfa = ? WHERE id = ?').run(raw, subject);
  else setSetting(`mfa:${subject}`, raw || '');
}

/** True when this login asks for a code after the password. The owner's can be switched off on the server (lost phone). */
export const mfaEnabled = (subject) => !(subject === 'owner' && process.env.BOSS_MFA_OFF === '1') && Boolean(read(subject)?.enabled);

/** Starts setting it up: a new secret, shown once as a QR code and as text. Not in force until a code is confirmed. */
export async function startMfa(subject, account) {
  const secret = newSecret();
  const old = read(subject);
  write(subject, { ...(old?.enabled ? old : {}), pending: secret });
  const url = otpauthUrl(secret, account);
  return { secret, otpauth: url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) };
}

/** Confirms the setup with a code from the app; from then on it is asked at every sign-in. */
export function confirmMfa(subject, code) {
  const m = read(subject);
  if (!m?.pending) return false;
  const n = verifyCode(m.pending, code);
  if (n === null) return false;
  write(subject, { secret: m.pending, enabled: true, last: n });
  return true;
}

/** Sets it up at once, already in force (the guest login: the owner hands its QR code over). */
export async function forceMfa(subject, account) {
  const secret = newSecret();
  write(subject, { secret, enabled: true, last: -1 });
  const url = otpauthUrl(secret, account);
  return { secret, otpauth: url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) };
}

export const disableMfa = (subject) => write(subject, null);

/** Checks a sign-in code; each code works only once. */
export function checkMfa(subject, code) {
  const m = read(subject);
  if (!m?.enabled) return false;
  const n = verifyCode(m.secret, code, m.last ?? -1);
  if (n === null) return false;
  write(subject, { ...m, last: n });
  return true;
}
