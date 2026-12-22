// The agency's database (see driver.js: a local SQLite file, or Turso when hosted).
// It is the source of truth; the Google Sheet ledger is a mirror of the tasks table.

import { openDatabase } from './driver.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const DB_PATH = process.env.DATABASE_PATH || './data/agency.db';
if (DB_PATH !== ':memory:') mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = openDatabase(DB_PATH);

db.exec(`

CREATE TABLE IF NOT EXISTS tasks (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id          TEXT UNIQUE,
  title            TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  assigned_by      TEXT NOT NULL,
  agent            TEXT NOT NULL,
  priority         TEXT NOT NULL,
  status           TEXT NOT NULL,
  deadline         TEXT,
  parent_task_id   TEXT,
  output_link      TEXT,
  output_summary   TEXT,
  blocked_reason   TEXT,
  created_at       TEXT NOT NULL,
  started_at       TEXT,
  completed_at     TEXT,
  updated_at       TEXT NOT NULL,
  sheet_synced_at  TEXT,
  sheet_error      TEXT
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_agent ON tasks(agent);

CREATE TABLE IF NOT EXISTS task_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id      TEXT NOT NULL,
  at           TEXT NOT NULL,
  actor        TEXT NOT NULL,
  from_status  TEXT,
  to_status    TEXT,
  note         TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_task ON task_events(task_id);

CREATE TABLE IF NOT EXISTS leads (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  category       TEXT,
  address        TEXT,
  district       TEXT,
  phone          TEXT,
  email          TEXT,
  website        TEXT,
  instagram      TEXT,
  facebook       TEXT,
  lat            REAL,
  lon            REAL,
  source         TEXT NOT NULL,
  source_ref     TEXT UNIQUE,
  missing        TEXT,
  status         TEXT NOT NULL DEFAULT 'New',
  notes          TEXT,
  found_by_task  TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

-- Everything an employee produces: outreach drafts, posts, brand kits, sites, chatbots, audits, briefs.
CREATE TABLE IF NOT EXISTS outputs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id       TEXT,
  agent         TEXT NOT NULL,
  kind          TEXT NOT NULL,
  title         TEXT NOT NULL,
  platform      TEXT,
  body          TEXT,
  path          TEXT,
  lead_id       INTEGER,
  client_slug   TEXT,
  status        TEXT NOT NULL DEFAULT 'draft',
  boss_comment  TEXT,
  created_at    TEXT NOT NULL,
  approved_at   TEXT,
  published_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_outputs_kind ON outputs(kind, status);

CREATE TABLE IF NOT EXISTS bookings (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  client_slug  TEXT NOT NULL,
  name         TEXT,
  contact      TEXT,
  when_text    TEXT,
  party_size   TEXT,
  message      TEXT,
  source       TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  thread      TEXT NOT NULL,
  role        TEXT NOT NULL,
  content     TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_thread ON chat_messages(thread, id);

-- Demo sites, brand kits, audits: kept here too, because free hosts wipe their disk on restart.
CREATE TABLE IF NOT EXISTS files (
  path        TEXT PRIMARY KEY,
  content     TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sent_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  output_id   INTEGER UNIQUE NOT NULL,
  lead_id     INTEGER NOT NULL,
  to_addr     TEXT NOT NULL,
  thread_id   TEXT,
  message_id  TEXT,
  test        INTEGER NOT NULL DEFAULT 1,
  sent_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS received_messages (
  message_id   TEXT PRIMARY KEY,
  thread_id    TEXT,
  lead_id      INTEGER NOT NULL,
  from_addr    TEXT,
  body         TEXT,
  test         INTEGER NOT NULL DEFAULT 1,
  task_id      TEXT,
  received_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id     TEXT,
  title       TEXT NOT NULL,
  wanted      INTEGER,
  status      TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_leads (
  project_id  INTEGER NOT NULL,
  lead_id     INTEGER NOT NULL,
  added_at    TEXT NOT NULL,
  PRIMARY KEY (project_id, lead_id)
);

CREATE TABLE IF NOT EXISTS project_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  INTEGER NOT NULL,
  at          TEXT NOT NULL,
  actor       TEXT NOT NULL,
  note        TEXT NOT NULL
);

-- Photos the Boss adds (uploaded, or a web address), and library photos the Boss hid.
CREATE TABLE IF NOT EXISTS media (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL,
  role        TEXT,
  ref         TEXT,
  lead_id     INTEGER,
  group_key   TEXT,
  mime        TEXT,
  data        TEXT,
  url         TEXT,
  alt         TEXT,
  source      TEXT,
  licence     TEXT,
  focus       TEXT,
  created_at  TEXT NOT NULL
);

-- What the Boss knows about a business: real menu, real reviews, facts, booking.
CREATE TABLE IF NOT EXISTS business_details (
  lead_id     INTEGER PRIMARY KEY,
  data        TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Workspaces: a client's own project (website, landing page, QR menu), built only after the Boss approves.
CREATE TABLE IF NOT EXISTS workspaces (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id         INTEGER NOT NULL,
  title           TEXT NOT NULL,
  status          TEXT NOT NULL,
  deliverables    TEXT,
  wishes          TEXT,
  plan            TEXT,
  extra           TEXT,
  site_output_id  INTEGER,
  handoff         TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id  INTEGER NOT NULL,
  who           TEXT NOT NULL,
  text          TEXT NOT NULL,
  at            TEXT NOT NULL,
  audience      TEXT NOT NULL DEFAULT 'team'
);
-- A client's own login to their workspace (the password is kept only as a scrypt hash).
CREATE TABLE IF NOT EXISTS client_accounts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id  INTEGER NOT NULL UNIQUE,
  username      TEXT NOT NULL UNIQUE,
  pass_hash     TEXT NOT NULL,
  pass_salt     TEXT NOT NULL,
  disabled      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  last_login    TEXT
);
-- Orders from a client's QR menu.
CREATE TABLE IF NOT EXISTS orders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  client_slug  TEXT NOT NULL,
  number       TEXT NOT NULL,
  items        TEXT NOT NULL,
  total        REAL NOT NULL,
  place        TEXT,
  table_no     TEXT,
  name         TEXT,
  contact      TEXT,
  note         TEXT,
  status       TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT
);
`);

// Added after the first release: older databases get these columns here.
{
  const have = new Set(db.prepare("SELECT name FROM pragma_table_info('leads')").all().map((r) => r.name));
  for (const c of ['need', 'score', 'evidence', 'checked_at', 'hours', 'details', 'city']) if (!have.has(c)) db.exec(`ALTER TABLE leads ADD COLUMN ${c} TEXT`);
}
if (!db.prepare("SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'lead_id'").get()) db.exec('ALTER TABLE tasks ADD COLUMN lead_id INTEGER');
if (!db.prepare("SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'project_id'").get()) db.exec('ALTER TABLE tasks ADD COLUMN project_id INTEGER');
if (!db.prepare("SELECT 1 FROM pragma_table_info('outputs') WHERE name = 'edited_at'").get()) db.exec('ALTER TABLE outputs ADD COLUMN edited_at TEXT');
if (!db.prepare("SELECT 1 FROM pragma_table_info('workspace_messages') WHERE name = 'audience'").get()) db.exec("ALTER TABLE workspace_messages ADD COLUMN audience TEXT NOT NULL DEFAULT 'team'");
// Clients sign in with their email (older logins keep their username too).
if (!db.prepare("SELECT 1 FROM pragma_table_info('client_accounts') WHERE name = 'email'").get()) db.exec('ALTER TABLE client_accounts ADD COLUMN email TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS client_accounts_email ON client_accounts(email)');
// Bookings: a real date, time and party, the guest's email and phone apart, a status the restaurant sets,
// and two secret links (the restaurant's to confirm or decline, the guest's to cancel).
{
  const have = new Set(db.prepare("SELECT name FROM pragma_table_info('bookings')").all().map((r) => r.name));
  for (const [c, t] of [['date', 'TEXT'], ['time', 'TEXT'], ['guests', 'INTEGER'], ['email', 'TEXT'], ['phone', 'TEXT'], ['status', "TEXT NOT NULL DEFAULT 'waiting'"], ['ref', 'TEXT'], ['token', 'TEXT'], ['guest_token', 'TEXT'], ['decided_at', 'TEXT'], ['decided_by', 'TEXT'], ['note', 'TEXT'], ['notify_error', 'TEXT']]) {
    if (!have.has(c)) db.exec(`ALTER TABLE bookings ADD COLUMN ${c} ${t}`);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS bookings_token ON bookings(token)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS bookings_guest_token ON bookings(guest_token)');
  db.exec('CREATE INDEX IF NOT EXISTS bookings_slot ON bookings(client_slug, date, time)');
}
// Photos are served at a long random address (/media/<token>), so nobody can guess the next one.
if (!db.prepare("SELECT 1 FROM pragma_table_info('media') WHERE name = 'token'").get()) db.exec('ALTER TABLE media ADD COLUMN token TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS media_token ON media(token)');
// The client's own profile (name, role, how to reach them, company and billing details), as JSON.
if (!db.prepare("SELECT 1 FROM pragma_table_info('client_accounts') WHERE name = 'profile'").get()) db.exec('ALTER TABLE client_accounts ADD COLUMN profile TEXT');

export const nowIso = () => new Date().toISOString();

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value == null ? null : String(value),
  );
}

/** Run fn inside a transaction. */
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
