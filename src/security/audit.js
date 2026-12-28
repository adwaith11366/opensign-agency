// Audit log: who did what and when. Sign-ins (and failed ones), two-step codes, lockouts, and every change made
// through the API by the owner, the guest login or a client. No passwords, codes or message text are recorded.
// Kept for 365 days (purgeAudit, hourly).

import { db, nowIso } from '../db/index.js';

db.exec(`CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, role TEXT, action TEXT NOT NULL,
  target TEXT, ok INTEGER NOT NULL DEFAULT 1, ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);`);

export function audit({ actor = 'unknown', role = null, action, target = null, ok = true, ip = null }) {
  try {
    db.prepare('INSERT INTO audit_log(at, actor, role, action, target, ok, ip) VALUES(?,?,?,?,?,?,?)')
      .run(nowIso(), String(actor).slice(0, 80), role, String(action).slice(0, 120), target == null ? null : String(target).slice(0, 200), ok ? 1 : 0, ip ? String(ip).slice(0, 64) : null);
  } catch (err) {
    console.error('[audit]', err.message);
  }
}

export function auditLog({ limit = 300, actor, action, failedOnly } = {}) {
  const where = [];
  const args = [];
  if (actor) { where.push('actor = ?'); args.push(actor); }
  if (action) { where.push('action LIKE ?'); args.push(`%${action}%`); }
  if (failedOnly) where.push('ok = 0');
  return db.prepare(`SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`).all(...args, Math.min(Number(limit) || 300, 2000));
}

export const purgeAudit = (days = 365) => db.prepare('DELETE FROM audit_log WHERE at < ?').run(new Date(Date.now() - days * 864e5).toISOString()).changes;
