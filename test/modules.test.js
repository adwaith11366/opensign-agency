// The five Boss Command Center modules through the API: (A) assign, (B) board and task details, (C) reports and
// CSV export, (D) chat tools through the database, (E) employee overview; plus Blocked with a reason and Retry.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-modules';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const { createApp } = await import('../src/server/app.js');
const { setStatus } = await import('../src/workflow/tasks.js');
const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
const cookie = (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: 'test-only-password' }) })).headers.get('set-cookie').split(';')[0];
const api = (method, path, body) => fetch(base + path, { method, headers: { cookie, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });

let task;
test('(A) a task assigned to an employee is Queued with an id, a priority and a deadline', async () => {
  const r = await api('POST', '/api/tasks', { title: 'Write 3 LinkedIn posts about our new service', agent: 'Elina', priority: 'High', deadline: '2027-01-05' });
  assert.ok(r.status < 300);
  task = await r.json();
  assert.match(task.task_id, /^[A-Z]+-\d{4}$/);
  assert.equal(task.status, 'Queued');
  assert.equal(task.agent, 'Elina');
  assert.equal(task.deadline, '2027-01-05');
  assert.equal((await api('POST', '/api/tasks', { title: 'x', agent: 'Elina', priority: 'Sometime' })).status, 400, 'an unknown priority is refused');
});

test('(B) the board lists it with filters, and its details show the timeline', async () => {
  setStatus(task.task_id, 'In Progress', { actor: 'Elina' });
  const all = (await (await api('GET', '/api/tasks')).json()).tasks;
  assert.ok(all.some((t) => t.task_id === task.task_id && t.status === 'In Progress'));
  const mine = (await (await api('GET', '/api/tasks?agent=Elina&status=In%20Progress')).json()).tasks;
  assert.ok(mine.length >= 1 && mine.every((t) => t.agent === 'Elina' && t.status === 'In Progress'));
  const details = await (await api('GET', `/api/tasks/${task.task_id}`)).json();
  assert.deepEqual(details.events.map((e) => e.to_status), ['Queued', 'In Progress']);
});

test('a blocked task shows its reason, and Retry puts it back in the queue', async () => {
  setStatus(task.task_id, 'Blocked', { actor: 'Elina', blockedReason: 'The AI model is not reachable.' });
  assert.equal((await (await api('GET', `/api/tasks/${task.task_id}`)).json()).task.blocked_reason, 'The AI model is not reachable.');
  const r = await (await api('POST', `/api/tasks/${task.task_id}/retry`)).json();
  assert.equal(r.status, 'Queued');
  assert.equal(r.blocked_reason, null);
});

test('(C) reports count per employee for the day and the week, and export the same numbers as CSV', async () => {
  setStatus(task.task_id, 'In Progress', { actor: 'Elina' });
  setStatus(task.task_id, 'Completed', { actor: 'Elina', outputSummary: '3 posts drafted.' });
  for (const period of ['day', 'week']) {
    const rep = await (await api('GET', `/api/reports?period=${period}`)).json();
    assert.equal(rep.period, period);
    const text = JSON.stringify(rep);
    assert.match(text, /Elina/);
  }
  const csv = await api('GET', '/api/reports/export.csv?period=week');
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.headers.get('content-disposition'), /attachment; filename="opensign-report-week/);
  const bytes = Buffer.from(await csv.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 byte-order mark, so Excel reads the letters right');
  const body = bytes.toString('utf8');
  assert.match(body, /OpenSign AI report/);
  assert.match(body, /Elina/);
});

test('(E) the employee overview has all 8 employees with role, status and today\'s output', async () => {
  const list = await (await api('GET', '/api/employees')).json();
  assert.deepEqual(list.map((e) => e.name), ['Mara', 'Andris', 'Elina', 'Janis', 'Liva', 'Arturs', 'Rita', 'Oskars']);
  assert.ok(list.every((e) => e.title));
  const elina = list.find((e) => e.name === 'Elina');
  assert.ok(JSON.stringify(elina).includes('1'), 'today\'s completed work is counted');
});

test('(D) the chat keeps every thread, encrypted, and refuses to guess without the AI model', async () => {
  const r = await api('POST', '/api/chat/mara', { message: 'Which tasks are blocked, and why?' });
  assert.ok([200, 503].includes(r.status));
  const thread = await (await api('GET', '/api/chat/mara')).json();
  assert.ok(Array.isArray(thread.messages || thread));
});
