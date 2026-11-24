// Mirrors database tasks into the Google Sheet ledger.
// Writes run one at a time in the background; a failure is recorded on the task (sheet_error)
// and retried by retryUnsynced(), so the dashboard never waits on Google.

import { db, nowIso } from '../db/index.js';
import { formatLocal } from '../lib/time.js';

const local = (iso) => (iso ? formatLocal(new Date(iso)) : '');

/** Database row -> ledger row (see ledger/schema.js). */
export function toLedgerTask(t) {
  return {
    taskId: t.task_id,
    timestamp: local(t.created_at),
    assignedBy: t.assigned_by,
    agentName: t.agent,
    description: t.description ? `${t.title}: ${t.description}` : t.title,
    priority: t.priority,
    status: t.status,
    outputLink: t.output_link ? absoluteLink(t.output_link) : '',
    completionTime: local(t.completed_at),
    deadline: t.deadline ?? '',
    blockedReason: t.blocked_reason ?? '',
    updatedAt: local(t.updated_at),
  };
}

function absoluteLink(link) {
  if (/^https?:\/\//.test(link)) return link;
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  return base.replace(/\/$/, '') + link;
}

let chain = Promise.resolve();
let bridge;

async function getBridge() {
  if (bridge === undefined) {
    const mod = await import('../bridges/sheets.js');
    bridge = mod.sheetsConfigured() ? mod : null;
  }
  return bridge;
}

export function syncTaskToLedger(task) {
  if (process.env.LEDGER_SYNC === 'off') return;
  chain = chain.then(async () => {
    const b = await getBridge();
    if (!b) return;
    // Re-read so a queued write always sends the newest state of the row.
    const fresh = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(task.task_id);
    if (!fresh) return;
    try {
      await b.upsertTaskRow(toLedgerTask(fresh));
      db.prepare('UPDATE tasks SET sheet_synced_at = ?, sheet_error = NULL WHERE task_id = ?').run(nowIso(), fresh.task_id);
    } catch (err) {
      db.prepare('UPDATE tasks SET sheet_error = ? WHERE task_id = ?').run(String(err.message).slice(0, 500), fresh.task_id);
    }
  });
  return chain;
}

/** Re-send tasks whose last sync failed or that changed since their last sync. */
export function retryUnsynced() {
  const rows = db
    .prepare('SELECT * FROM tasks WHERE sheet_synced_at IS NULL OR sheet_error IS NOT NULL OR updated_at > sheet_synced_at LIMIT 50')
    .all();
  rows.forEach((t) => syncTaskToLedger(t));
  return rows.length;
}

export async function ledgerStatus() {
  const b = await getBridge();
  const pending = db
    .prepare('SELECT COUNT(*) n FROM tasks WHERE sheet_synced_at IS NULL OR sheet_error IS NOT NULL OR updated_at > sheet_synced_at')
    .get().n;
  const lastError = db.prepare('SELECT sheet_error FROM tasks WHERE sheet_error IS NOT NULL ORDER BY updated_at DESC LIMIT 1').get();
  return {
    configured: Boolean(b),
    sheetUrl: process.env.LEDGER_SHEET_ID ? `https://docs.google.com/spreadsheets/d/${process.env.LEDGER_SHEET_ID}/edit` : null,
    pending: b ? pending : null,
    lastError: lastError?.sheet_error ?? null,
  };
}

/** Wait for queued writes (used by scripts and tests). */
export const flushLedger = () => chain;
