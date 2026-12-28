// Leads, outputs, bookings and chat history.
import { decrypt, encrypt } from '../security/crypto.js';
import { db, nowIso } from './index.js';

// ---------- leads ----------

/** Insert a lead unless one with the same source_ref exists. Returns { lead, created }. */
export function upsertLead(lead) {
  if (lead.source_ref) {
    const existing = db.prepare('SELECT * FROM leads WHERE source_ref = ?').get(lead.source_ref);
    if (existing) return { lead: existing, created: false };
  }
  const now = nowIso();
  const res = db
    .prepare(
      `INSERT INTO leads(name, category, address, district, city, phone, email, website, instagram, facebook,
         lat, lon, source, source_ref, missing, status, notes, found_by_task, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      lead.name,
      lead.category ?? null,
      lead.address ?? null,
      lead.district ?? null,
      lead.city ?? null,
      lead.phone ?? null,
      lead.email ?? null,
      lead.website ?? null,
      lead.instagram ?? null,
      lead.facebook ?? null,
      lead.lat ?? null,
      lead.lon ?? null,
      lead.source,
      lead.source_ref ?? null,
      lead.missing ?? null,
      lead.status ?? 'New',
      lead.notes ?? null,
      lead.found_by_task ?? null,
      now,
      now,
    );
  const id = Number(res.lastInsertRowid);
  if (lead.need) updateLead(id, { need: lead.need, score: lead.score, evidence: lead.evidence, checked_at: now });
  updateLead(id, { hours: lead.hours ?? null, details: lead.details ?? null });
  return { lead: getLead(id), created: true };
}

export const getLead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id ?? null) ?? null;

export function updateLead(id, changes) {
  const allowed = ['status', 'notes', 'email', 'phone', 'instagram', 'facebook', 'website', 'need', 'score', 'evidence', 'checked_at', 'missing', 'hours', 'details'];
  const keys = Object.keys(changes).filter((k) => allowed.includes(k));
  if (!keys.length) return getLead(id);
  db.prepare(`UPDATE leads SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(
    ...keys.map((k) => changes[k]),
    nowIso(),
    id,
  );
  return getLead(id);
}

export function listLeads({ status, since, until, q, limit = 500 } = {}) {
  const where = [];
  const args = [];
  if (status) { where.push('status = ?'); args.push(status); }
  if (since) { where.push('created_at >= ?'); args.push(since); }
  if (until) { where.push('created_at < ?'); args.push(until); }
  if (q) { where.push('(name LIKE ? OR category LIKE ? OR address LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const sql = `SELECT * FROM leads ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
  return db.prepare(sql).all(...args, limit);
}

// ---------- outputs ----------

export function addOutput(o) {
  const res = db
    .prepare(
      `INSERT INTO outputs(task_id, agent, kind, title, platform, body, path, lead_id, client_slug, status, created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      o.task_id ?? null,
      o.agent,
      o.kind,
      o.title,
      o.platform ?? null,
      o.body ?? null,
      o.path ?? null,
      o.lead_id ?? null,
      o.client_slug ?? null,
      o.status ?? 'draft',
      nowIso(),
    );
  return getOutput(Number(res.lastInsertRowid));
}

export const getOutput = (id) => db.prepare('SELECT * FROM outputs WHERE id = ?').get(id) ?? null;

export function listOutputs({ kind, status, agent, task_id, client_slug, since, until, platform, limit = 300 } = {}) {
  const where = [];
  const args = [];
  const add = (sql, v) => { where.push(sql); args.push(v); };
  if (kind) add('kind = ?', kind);
  if (status) add('status = ?', status);
  if (agent) add('agent = ?', agent);
  if (task_id) add('task_id = ?', task_id);
  if (client_slug) add('client_slug = ?', client_slug);
  if (platform) add('platform = ?', platform);
  if (since) add('created_at >= ?', since);
  if (until) add('created_at < ?', until);
  const sql = `SELECT * FROM outputs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
  return db.prepare(sql).all(...args, limit);
}

export function setOutputStatus(id, status, comment) {
  const now = nowIso();
  const col = status === 'approved' ? ', approved_at = ?' : status === 'published' || status === 'sent' ? ', published_at = ?' : '';
  const args = [status, comment ?? null];
  if (col) args.push(now);
  db.prepare(`UPDATE outputs SET status = ?, boss_comment = COALESCE(?, boss_comment)${col} WHERE id = ?`).run(...args, id);
  return getOutput(id);
}

/** The Boss changes the text of an output. */
export function editOutput(id, changes) {
  const allowed = ['body', 'title'];
  const keys = Object.keys(changes).filter((k) => allowed.includes(k));
  if (keys.length) db.prepare(`UPDATE outputs SET ${keys.map((k) => `${k} = ?`).join(', ')}, edited_at = ? WHERE id = ?`).run(...keys.map((k) => changes[k]), nowIso(), id);
  return getOutput(id);
}

// ---------- bookings ----------

export function addBooking(b) {
  const res = db
    .prepare(
      'INSERT INTO bookings(client_slug, name, contact, when_text, party_size, message, source, created_at) VALUES(?,?,?,?,?,?,?,?)',
    )
    .run(b.client_slug, b.name ?? null, b.contact ?? null, b.when_text ?? null, b.party_size ?? null, b.message ?? null, b.source ?? 'form', nowIso());
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(res.lastInsertRowid));
}

export const listBookings = (client_slug) =>
  client_slug
    ? db.prepare('SELECT * FROM bookings WHERE client_slug = ? ORDER BY id DESC').all(client_slug)
    : db.prepare('SELECT * FROM bookings ORDER BY id DESC LIMIT 200').all();

// ---------- chat ----------

export function addChatMessage(thread, role, content) {
  // The text is stored encrypted (AES-256-GCM); only the thread and time stay readable.
  db.prepare('INSERT INTO chat_messages(thread, role, content, created_at) VALUES(?,?,?,?)').run(thread, role, encrypt(content, 'chat'), nowIso());
}

export const getChatHistory = (thread, limit = 100) =>
  db
    .prepare('SELECT * FROM (SELECT * FROM chat_messages WHERE thread = ? ORDER BY id DESC LIMIT ?) ORDER BY id ASC')
    .all(thread, limit)
    .map((m) => ({ ...m, content: decrypt(m.content, 'chat') }));
