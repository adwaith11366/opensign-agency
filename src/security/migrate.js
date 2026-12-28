// Encrypts personal data written before encryption at rest was on, and re-encrypts data under an old key
// (key rotation). Runs at every start (cheap when there is nothing to do) and from scripts/rotate-data-key.js.

import { db, getSetting, setSetting, tx } from '../db/index.js';
import { decrypt, encrypt, isEncrypted, needsRotation } from './crypto.js';

const COLUMNS = [
  // table, id column, value column, context (bound into the encryption)
  ['chat_messages', 'id', 'content', 'chat'],
  ['workspace_messages', 'id', 'text', 'workspace-message'],
  ['client_accounts', 'id', 'profile', 'client-profile'],
  ['client_accounts', 'id', 'mfa', 'mfa'],
];

export function encryptAtRest() {
  let changed = 0;
  tx(() => {
    for (const [table, idCol, col, ctx] of COLUMNS) {
      for (const row of db.prepare(`SELECT ${idCol} AS id, ${col} AS v FROM ${table} WHERE ${col} IS NOT NULL AND ${col} != ''`).all()) {
        if (isEncrypted(row.v) && !needsRotation(row.v)) continue;
        db.prepare(`UPDATE ${table} SET ${col} = ? WHERE ${idCol} = ?`).run(encrypt(decrypt(row.v, ctx), ctx), row.id);
        changed++;
      }
    }
    for (const key of ['mfa:owner', 'mfa:guest']) {
      const v = getSetting(key, '');
      if (v && needsRotation(v)) { setSetting(key, encrypt(decrypt(v, 'mfa'), 'mfa')); changed++; }
    }
  });
  return changed;
}
