// Two-step login: time-based one-time codes (TOTP, RFC 6238) as Google Authenticator, Microsoft Authenticator
// and others make them: HMAC-SHA1 over a 30-second counter, 6 digits. A code is accepted one step early or late
// (clock drift), and each code only once (replay protection).

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of String(s).toUpperCase().replace(/[\s=-]/g, '')) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error('Not a base32 secret');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** A new random 160-bit secret, in base32 as authenticator apps expect. */
export const newSecret = () => base32Encode(randomBytes(20));

const counterAt = (ms) => Math.floor(ms / 30000);

export function codeFor(secret, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

export const currentCode = (secret, ms = Date.now()) => codeFor(secret, counterAt(ms));

/**
 * Checks a code. Returns the counter it matched (to be stored, so it cannot be used again), or null.
 * lastCounter: the counter of the last accepted code.
 */
export function verifyCode(secret, code, lastCounter = -1, ms = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const now = counterAt(ms);
  for (const step of [0, -1, 1]) {
    const n = now + step;
    if (n <= lastCounter) continue;
    if (timingSafeEqual(Buffer.from(codeFor(secret, n)), Buffer.from(c))) return n;
  }
  return null;
}

/** The address an authenticator app reads from a QR code. */
export const otpauthUrl = (secret, account, issuer = 'OpenSign AI') =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
