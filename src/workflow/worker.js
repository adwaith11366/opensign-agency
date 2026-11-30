// The worker: every few seconds each idle employee picks up its next Queued task,
// marks it In Progress, does the work, and marks it Completed or Blocked.

import { EMPLOYEES } from '../config/employees.js';
import { AiUnavailableError } from '../ai/index.js';
import { listTasks, nextQueuedTask, setStatus } from './tasks.js';
import { HANDLERS } from '../employees/index.js';
import { takeIntoWorkflow } from './intake.js';
import { afterProjectTask } from './projects.js';
import { BlockedError } from './errors.js';
import { asEmployee } from '../employees/kit.js';

const running = new Map(); // employee name -> task_id
let timer = null;

export function runningTasks() {
  return Object.fromEntries(running);
}

async function runOne(employee, task) {
  running.set(employee.name, task.task_id);
  try {
    setStatus(task.task_id, 'In Progress', { actor: employee.name, note: 'Picked up' });
    const handler = HANDLERS[employee.id];
    const result = takeIntoWorkflow(task) ?? await asEmployee(employee.id, () => handler(task));
    afterProjectTask({ ...task, project_id: task.project_id ?? null }, result.summary ?? 'Done.');
    setStatus(task.task_id, 'Completed', {
      actor: employee.name,
      outputLink: result.outputLink ?? null,
      outputSummary: result.summary ?? null,
      note: result.summary,
    });
  } catch (err) {
    const reason =
      err instanceof BlockedError || err instanceof AiUnavailableError ? err.message : `Error: ${err.message}`;
    if (!(err instanceof BlockedError) && !(err instanceof AiUnavailableError)) {
      console.error(`[worker] ${employee.name} ${task.task_id} failed:`, err);
    }
    afterProjectTask(task, `Blocked: ${reason.slice(0, 300)}`, true);
    setStatus(task.task_id, 'Blocked', { actor: employee.name, blockedReason: reason.slice(0, 500) });
  } finally {
    running.delete(employee.name);
  }
}

/** One pass: start a task for every idle employee that has one queued. */
export function tick() {
  const started = [];
  for (const e of EMPLOYEES) {
    if (running.has(e.name)) continue;
    const task = nextQueuedTask(e.name);
    if (!task) continue;
    started.push(runOne(e, task));
  }
  return Promise.all(started);
}

/** Tasks left In Progress by a stopped server go back to the queue. */
export function requeueInterrupted() {
  const stuck = listTasks({ status: 'In Progress' }).filter((t) => !running.has(t.agent));
  for (const t of stuck) setStatus(t.task_id, 'Queued', { actor: 'system', note: 'Server restarted while this was running; queued again' });
  return stuck.length;
}

export function startWorker(intervalMs = Number(process.env.WORKER_INTERVAL_MS) || 4000) {
  if (timer) return;
  const n = requeueInterrupted();
  if (n) console.log(`[worker] ${n} interrupted task(s) queued again`);
  timer = setInterval(() => {
    tick().catch((err) => console.error('[worker] tick failed:', err));
  }, intervalMs);
  console.log(`[worker] started, checking for queued tasks every ${intervalMs / 1000}s`);
}

export function stopWorker() {
  clearInterval(timer);
  timer = null;
}
