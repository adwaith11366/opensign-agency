// Tasks: create, move through statuses, query. Every change is logged in task_events
// and mirrored to the Google Sheet ledger (when it is configured).

import { db, nowIso, tx } from '../db/index.js';
import { findEmployee } from '../config/employees.js';
import { PRIORITIES, STATUSES } from '../ledger/schema.js';
import { syncTaskToLedger } from '../ledger/sync.js';

export const PRIORITY_RANK = { Urgent: 0, High: 1, Medium: 2, Low: 3 };

export class TaskError extends Error {}

function normaliseAgent(agent) {
  const e = findEmployee(agent);
  if (!e) throw new TaskError(`Unknown employee "${agent}". Use one of: Mara, Andris, Elina, Janis, Liva, Arturs, Rita, Oskars.`);
  return e.name;
}

export function getTask(taskId) {
  return db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId) ?? null;
}

export function getTaskEvents(taskId) {
  return db.prepare('SELECT * FROM task_events WHERE task_id = ? ORDER BY id').all(taskId);
}

function logEvent(taskId, actor, from, to, note) {
  db.prepare('INSERT INTO task_events(task_id, at, actor, from_status, to_status, note) VALUES(?,?,?,?,?,?)').run(
    taskId,
    nowIso(),
    actor,
    from,
    to,
    note ?? null,
  );
}

/**
 * Create a task. Required: title, agent. Returns the saved row.
 * @param {{title:string, description?:string, agent:string, priority?:string, deadline?:string,
 *          assignedBy?:string, parentTaskId?:string}} input
 */
export function createTask(input) {
  const title = String(input.title ?? '').trim();
  if (!title) throw new TaskError('A task needs a title.');
  const agent = normaliseAgent(input.agent);
  const priority = input.priority || 'Medium';
  if (!PRIORITIES.includes(priority)) throw new TaskError(`Priority must be one of ${PRIORITIES.join(', ')}.`);
  const deadline = input.deadline ? String(input.deadline).slice(0, 10) : null;
  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new TaskError('Deadline must be YYYY-MM-DD.');
  const assignedBy = input.assignedBy || 'Boss';
  const now = nowIso();

  const task = tx(() => {
    const res = db
      .prepare(
        `INSERT INTO tasks(title, description, assigned_by, agent, priority, status, deadline, parent_task_id, lead_id, project_id, created_at, updated_at)
         VALUES(?,?,?,?,?,'Queued',?,?,?,?,?,?)`,
      )
      .run(title, input.description ?? '', assignedBy, agent, priority, deadline, input.parentTaskId ?? null, input.leadId ?? null, input.projectId ?? null, now, now);
    const id = Number(res.lastInsertRowid);
    const taskId = `OS-${String(id).padStart(4, '0')}`;
    db.prepare('UPDATE tasks SET task_id = ? WHERE id = ?').run(taskId, id);
    logEvent(taskId, assignedBy, null, 'Queued', `Assigned to ${agent}`);
    return getTask(taskId);
  });
  syncTaskToLedger(task);
  return task;
}

/**
 * Move a task to a new status.
 * @param {string} taskId
 * @param {string} status  Queued | In Progress | Blocked | Completed
 * @param {{actor?:string, note?:string, outputLink?:string, outputSummary?:string, blockedReason?:string}} [opts]
 */
export function setStatus(taskId, status, opts = {}) {
  if (!STATUSES.includes(status)) throw new TaskError(`Status must be one of ${STATUSES.join(', ')}.`);
  const task = getTask(taskId);
  if (!task) throw new TaskError(`Task ${taskId} not found.`);
  const now = nowIso();
  const fields = { status, updated_at: now };
  if (status === 'In Progress' && !task.started_at) fields.started_at = now;
  if (status === 'Completed') fields.completed_at = now;
  if (status !== 'Completed') fields.completed_at = null;
  fields.blocked_reason = status === 'Blocked' ? opts.blockedReason || task.blocked_reason || 'No reason given' : null;
  if (opts.outputLink !== undefined) fields.output_link = opts.outputLink;
  if (opts.outputSummary !== undefined) fields.output_summary = opts.outputSummary;

  const keys = Object.keys(fields);
  db.prepare(`UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE task_id = ?`).run(
    ...keys.map((k) => fields[k]),
    taskId,
  );
  logEvent(taskId, opts.actor || 'system', task.status, status, opts.note || (status === 'Blocked' ? fields.blocked_reason : null));
  const updated = getTask(taskId);
  syncTaskToLedger(updated);
  return updated;
}

/** Edit title, description, priority, deadline or agent of a task that is not running. */
export function editTask(taskId, changes, actor = 'Boss') {
  const task = getTask(taskId);
  if (!task) throw new TaskError(`Task ${taskId} not found.`);
  const fields = {};
  if (changes.title) fields.title = String(changes.title);
  if (changes.description !== undefined) fields.description = String(changes.description);
  if (changes.priority) {
    if (!PRIORITIES.includes(changes.priority)) throw new TaskError('Bad priority.');
    fields.priority = changes.priority;
  }
  if (changes.deadline !== undefined) fields.deadline = changes.deadline || null;
  if (changes.agent) fields.agent = normaliseAgent(changes.agent);
  if (!Object.keys(fields).length) return task;
  fields.updated_at = nowIso();
  const keys = Object.keys(fields);
  db.prepare(`UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE task_id = ?`).run(...keys.map((k) => fields[k]), taskId);
  logEvent(taskId, actor, task.status, task.status, `Edited: ${keys.filter((k) => k !== 'updated_at').join(', ')}`);
  const updated = getTask(taskId);
  syncTaskToLedger(updated);
  return updated;
}

/**
 * Query tasks.
 * @param {{agent?:string, status?:string, priority?:string, since?:string, until?:string,
 *          dateField?:'created_at'|'completed_at'|'updated_at', q?:string, parent?:string, limit?:number}} f
 */
export function listTasks(f = {}) {
  const where = [];
  const args = [];
  const add = (sql, v) => { where.push(sql); args.push(v); };
  if (f.agent) add('agent = ?', normaliseAgent(f.agent));
  if (f.status) add('status = ?', f.status);
  if (f.priority) add('priority = ?', f.priority);
  const dateField = ['created_at', 'completed_at', 'updated_at'].includes(f.dateField) ? f.dateField : 'created_at';
  if (f.since) add(`${dateField} >= ?`, f.since);
  if (f.until) add(`${dateField} < ?`, f.until);
  if (f.parent) add('parent_task_id = ?', f.parent);
  if (f.q) {
    where.push('(title LIKE ? OR description LIKE ? OR task_id LIKE ?)');
    args.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`);
  }
  const limit = Math.min(Number(f.limit) || 1000, 5000);
  const sql = `SELECT * FROM tasks ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
  return db.prepare(sql).all(...args, limit);
}

/** Next queued task for an employee: highest priority first, then oldest. */
export function nextQueuedTask(agentName) {
  return (
    db
      .prepare(
        `SELECT * FROM tasks WHERE status = 'Queued' AND agent = ?
         ORDER BY CASE priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END, id LIMIT 1`,
      )
      .get(agentName) ?? null
  );
}

export function countByStatus() {
  const out = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of db.prepare('SELECT status, COUNT(*) n FROM tasks GROUP BY status').all()) out[r.status] = r.n;
  return out;
}
