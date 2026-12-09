// Start fresh: clears the old work the Boss no longer needs. Businesses with an animated (cinematic)
// website stay, with everything of theirs; the Boss can tick more to keep, or untick any. Everything
// else goes: the other businesses, every task (except ones being worked on right now), their emails,
// drafts, projects, bookings and orders. Settings, the photo library and Gmail/AI setup are not touched.

import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { db, tx } from '../db/index.js';
import { SITES_DIR } from '../employees/common.js';

export class FreshError extends Error {}

const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const ids = (rows, k = 'id') => rows.map((r) => r[k]);
// SQL "IN (?,?)" for a list; an empty list gets one value that matches nothing (NOT IN (NULL) would match nothing either way).
const inList = (n) => Array.from({ length: Math.max(1, n) }, () => '?').join(',');
const orNone = (list, none) => (list.length ? list : [none]);
// An animated website, however its record was formatted.
const CINEMATIC = `(body LIKE '%"template": "cinematic"%' OR body LIKE '%"template":"cinematic"%')`;

/** Leads with an animated website that was not turned down. */
function cinematicLeads() {
  return new Set(ids(db.prepare(`SELECT DISTINCT lead_id FROM outputs WHERE kind = 'site' AND lead_id IS NOT NULL
    AND status != 'rejected' AND ${CINEMATIC}`).all(), 'lead_id'));
}

/** Every business, and whether it stays by default, for the Boss to check before anything is deleted. */
export function freshPreview() {
  const keepByDefault = cinematicLeads();
  const site = db.prepare(`SELECT client_slug, status FROM outputs WHERE kind = 'site' AND lead_id = ? AND status != 'rejected' AND ${CINEMATIC} ORDER BY id DESC LIMIT 1`);
  const ws = db.prepare('SELECT status FROM workspaces WHERE lead_id = ? ORDER BY id DESC LIMIT 1');
  const leads = db.prepare('SELECT id, name, category, status, email FROM leads ORDER BY name COLLATE NOCASE').all().map((l) => {
    const s = site.get(l.id);
    return { ...l, keep: keepByDefault.has(l.id), site: s ? s.status : null, workspace: ws.get(l.id)?.status || null };
  });
  const count = (sql) => db.prepare(sql).get().n;
  return {
    leads,
    totals: {
      tasks: count("SELECT COUNT(*) n FROM tasks WHERE status != 'In Progress'"),
      working: count("SELECT COUNT(*) n FROM tasks WHERE status = 'In Progress'"),
      projects: count('SELECT COUNT(*) n FROM projects'),
      chat: count('SELECT COUNT(*) n FROM chat_messages'),
    },
  };
}

/**
 * Deletes everything but the businesses in keepIds (and what belongs to them).
 * confirm must be the word DELETE, so a stray click can never wipe the agency.
 */
export function startFresh({ keepIds = [], clearChat = false, confirm = '' } = {}) {
  if (confirm !== 'DELETE') throw new FreshError('Type DELETE to confirm.');
  const keepIds_ = [...new Set((Array.isArray(keepIds) ? keepIds : []).map(Number).filter(Number.isInteger))];
  const keep = orNone(keepIds_, -1);
  const K = inList(keep.length);

  // The site folders of kept businesses: from their outputs and their workspaces.
  const keptSlugs = new Set([
    ...ids(db.prepare(`SELECT DISTINCT client_slug FROM outputs WHERE client_slug IS NOT NULL AND lead_id IN (${K})`).all(...keep), 'client_slug'),
    ...db.prepare(`SELECT extra FROM workspaces WHERE lead_id IN (${K})`).all(...keep).map((w) => parse(w.extra, {}).slug).filter(Boolean),
  ]);
  // Every site folder there is now: from outputs, workspaces and the stored copies of the pages.
  const slugsNow = () => new Set([
    ...ids(db.prepare('SELECT DISTINCT client_slug FROM outputs WHERE client_slug IS NOT NULL').all(), 'client_slug'),
    ...db.prepare('SELECT extra FROM workspaces').all().map((w) => parse(w.extra, {}).slug).filter(Boolean),
  ]);
  const allSlugs = new Set([...slugsNow(), ...db.prepare("SELECT path FROM files WHERE path LIKE 'sites/%'").all().map((f) => f.path.split('/')[1]).filter(Boolean)]);
  let goneSlugs = [];
  const S = orNone([...keptSlugs], '\u0000none');
  const SL = inList(S.length);

  const done = {};
  const run = (name, sql, ...args) => { done[name] = (done[name] || 0) + Number(db.prepare(sql).run(...args).changes); };

  tx(() => {
    // Tasks: all of them, except those an employee is working on right now.
    run('task events', "DELETE FROM task_events WHERE task_id NOT IN (SELECT task_id FROM tasks WHERE status = 'In Progress')");
    run('tasks', "DELETE FROM tasks WHERE status != 'In Progress'");
    run('projects', 'DELETE FROM project_log');
    run('projects', 'DELETE FROM project_leads');
    run('projects', 'DELETE FROM projects');
    // Workspaces of the businesses that go, with their messages and client logins.
    const goneWs = ids(db.prepare(`SELECT id FROM workspaces WHERE lead_id NOT IN (${K})`).all(...keep));
    const gw = orNone(goneWs, -1);
    const W = inList(gw.length);
    run('workspace messages', `DELETE FROM workspace_messages WHERE workspace_id IN (${W})`, ...gw);
    run('client logins', `DELETE FROM client_accounts WHERE workspace_id IN (${W})`, ...gw);
    run('workspaces', `DELETE FROM workspaces WHERE id IN (${W})`, ...gw);
    // Emails.
    run('emails', `DELETE FROM sent_messages WHERE lead_id NOT IN (${K})`, ...keep);
    run('emails', `DELETE FROM received_messages WHERE lead_id NOT IN (${K})`, ...keep);
    // Outputs: everything not belonging to a kept business (by lead or site), except a kept workspace's site.
    // A kept business also loses its old non-animated drafts and anything turned down.
    run('drafts and outputs', `DELETE FROM outputs WHERE
      id NOT IN (SELECT site_output_id FROM workspaces WHERE site_output_id IS NOT NULL)
      AND (
        NOT (COALESCE(lead_id, -1) IN (${K}) OR COALESCE(client_slug, '') IN (${SL}))
        OR status = 'rejected'
        OR (kind = 'site' AND NOT ${CINEMATIC})
      )`, ...keep, ...S);
    run('bookings', `DELETE FROM bookings WHERE client_slug NOT IN (${SL})`, ...S);
    run('orders', `DELETE FROM orders WHERE client_slug NOT IN (${SL})`, ...S);
    // Photos uploaded for a business that goes (the shared photo library has no business and stays).
    run('photos', `DELETE FROM media WHERE lead_id IS NOT NULL AND lead_id NOT IN (${K})`, ...keep);
    run('business details', `DELETE FROM business_details WHERE lead_id NOT IN (${K})`, ...keep);
    run('businesses', `DELETE FROM leads WHERE id NOT IN (${K})`, ...keep);
    // Site folders nothing points to any more (a kept business's old plain draft included).
    const left = slugsNow();
    goneSlugs = [...allSlugs].filter((x) => !left.has(x) && /^[a-z0-9-]+$/.test(x));
    for (const s of goneSlugs) run('site files', "DELETE FROM files WHERE path LIKE ? ESCAPE '\\'", `sites/${s.replace(/[\\%_]/g, (c) => `\\${c}`)}/%`);
    if (clearChat) run('chat messages', 'DELETE FROM chat_messages');
  });

  // The pages on disk, after the database (a failure here leaves only files nobody links to).
  for (const s of goneSlugs) {
    try { rmSync(join(SITES_DIR, s), { recursive: true, force: true }); } catch { /* already gone */ }
  }
  return { kept: keepIds_.length, deleted: done };
}

/** The Google Sheet's task list, rewritten with the tasks that are left (the other tabs follow by themselves). */
export async function rewriteLedger() {
  if (process.env.LEDGER_SYNC === 'off') return false;
  const sheets = await import('../bridges/sheets.js');
  if (!sheets.sheetsConfigured()) return false;
  const { COLUMNS, LEDGER_TAB, taskToRow } = await import('../ledger/schema.js');
  const { toLedgerTask } = await import('../ledger/sync.js');
  const rows = db.prepare('SELECT * FROM tasks ORDER BY id').all().map((t) => taskToRow(toLedgerTask(t)));
  await sheets.writeTab(LEDGER_TAB, [COLUMNS.map((c) => c.header), ...rows]);
  return true;
}
