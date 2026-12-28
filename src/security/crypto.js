// Encryption at rest: AES-256-GCM for personal data in the database (chat history, workspace messages, client
// profiles, authenticator secrets). Each value is stored as "enc:v1:<key id>:<base64url(iv | tag | ciphertext)>",
// with a fresh 96-bit random IV, and bound to its place (for example "chat") as additional authenticated data,
// so a value copied into another column does not decrypt.
//
// The key: DATA_ENCRYPTION_KEY (32 random bytes as 64 hex characters or base64). Without it, a key is derived
// from SESSION_SECRET with HKDF-SHA256, so a fresh install is encrypted too. Rotation: put the old key in
// DATA_ENCRYPTION_KEY_OLD, the new one in DATA_ENCRYPTION_KEY, and run scripts/rotate-data-key.js.

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

const PREFIX = 'enc:v1:';

function parseKey(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const buf = /^[0-9a-f]{64}$/i.test(s) ? Buffer.from(s, 'hex') : Buffer.from(s, 'base64');
  if (buf.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64).');
  return buf;
}

const kid = (key) => createHash('sha256').update(key).digest('hex').slice(0, 8);

let cache = null;
function keys() {
  const sig = `${process.env.DATA_ENCRYPTION_KEY || ''}|${process.env.DATA_ENCRYPTION_KEY_OLD || ''}|${process.env.SESSION_SECRET || ''}`;
  if (cache?.sig === sig) return cache;
  let current = parseKey(process.env.DATA_ENCRYPTION_KEY);
  const derived = !current;
  if (!current) {
    const secret = process.env.SESSION_SECRET;
    if (!secret || secret.length < 16) throw new Error('Set DATA_ENCRYPTION_KEY (or SESSION_SECRET) to encrypt data at rest.');
    current = Buffer.from(hkdfSync('sha256', secret, 'opensign-ai', 'data-encryption-v1', 32));
  }
  const all = new Map([[kid(current), current]]);
  const old = parseKey(process.env.DATA_ENCRYPTION_KEY_OLD);
  if (old) all.set(kid(old), old);
  // Data written while the key was derived from SESSION_SECRET stays readable after a DATA_ENCRYPTION_KEY is set
  // (the start-up migration then re-encrypts it with the new key).
  const secret = process.env.SESSION_SECRET;
  if (!derived && secret && secret.length >= 16) {
    const d = Buffer.from(hkdfSync('sha256', secret, 'opensign-ai', 'data-encryption-v1', 32));
    if (!all.has(kid(d))) all.set(kid(d), d);
  }
  cache = { sig, current, currentId: kid(current), all, derived };
  return cache;
}

export const keyInfo = () => ({ keyId: keys().currentId, derivedFromSessionSecret: keys().derived });
export const isEncrypted = (v) => typeof v === 'string' && v.startsWith(PREFIX);

/** Encrypts a string (null and undefined stay as they are). context: where it is stored, e.g. "chat". */
export function encrypt(text, context = '') {
  if (text == null || isEncrypted(text)) return text;
  const { current, currentId } = keys();
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', current, iv);
  c.setAAD(Buffer.from(context));
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `${PREFIX}${currentId}:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')}`;
}

/** Decrypts what encrypt() made; plain text (written before encryption was on) is returned as it is. */
export function decrypt(value, context = '') {
  if (!isEncrypted(value)) return value;
  const [id, data] = value.slice(PREFIX.length).split(':');
  const key = keys().all.get(id);
  if (!key) throw new Error(`No key for encrypted data (key id ${id}). Set DATA_ENCRYPTION_KEY_OLD.`);
  const buf = Buffer.from(data, 'base64url');
  const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
}

/** True when a value is encrypted with an old key (scripts/rotate-data-key.js re-encrypts those). */
export const needsRotation = (value) => isEncrypted(value) && value.slice(PREFIX.length, PREFIX.length + 8) !== keys().currentId;

/** A client's profile (stored encrypted as JSON; older plain JSON still reads). */
export function readProfile(raw) {
  if (!raw) return null;
  try { return JSON.parse(decrypt(raw, 'client-profile')); } catch { return null; }
}
