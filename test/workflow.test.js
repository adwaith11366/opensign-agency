// Workflow tests on an in-memory database. No network, no AI model, no Google.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-data';
process.env.OVERPASS_URL = 'http://127.0.0.1:9/'; // closed port: lead searches fail fast, offline
process.env.NOMINATIM_URL = 'http://127.0.0.1:9/search'; // same for the backup lead search

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createTask, setStatus, getTask, getTaskEvents, listTasks, countByStatus } = await import('../src/workflow/tasks.js');
const { tick } = await import('../src/workflow/worker.js');
const { addOutput, upsertLead } = await import('../src/db/records.js');
const { decide } = await import('../src/workflow/approvals.js');
const { agencyReport, reportCsv } = await import('../src/reports/agency.js');
const { runTool } = await import('../src/chat/assistant.js');
const { buildBriefFromDb } = await import('../src/reports/brief-service.js');
const { toLedgerTask } = await import('../src/ledger/sync.js');

test('a task gets an ID, a Queued event and a ledger row shape', () => {
  const t = createTask({ title: 'Find 10 bakeries in Avoti', agent: 'andris', priority: 'High', deadline: '2026-12-01' });
  assert.match(t.task_id, /^OS-\d{4}$/);
  assert.equal(t.agent, 'Andris');
  assert.equal(t.status, 'Queued');
  assert.equal(getTaskEvents(t.task_id)[0].to_status, 'Queued');
  const row = toLedgerTask(t);
  assert.equal(row.taskId, t.task_id);
  assert.equal(row.assignedBy, 'Boss');
  assert.equal(row.status, 'Queued');
});

test('status changes stamp times and keep a history', () => {
  const t = createTask({ title: 'Audit https://example.com', agent: 'Oskars' });
  setStatus(t.task_id, 'In Progress', { actor: 'Oskars' });
  setStatus(t.task_id, 'Blocked', { actor: 'Oskars', blockedReason: 'Site down' });
  assert.equal(getTask(t.task_id).blocked_reason, 'Site down');
  const done = setStatus(t.task_id, 'Completed', { actor: 'Oskars', outputLink: '/files/x.html' });
  assert.ok(done.started_at && done.completed_at);
  assert.equal(done.blocked_reason, null);
  assert.deepEqual(getTaskEvents(t.task_id).map((e) => e.to_status), ['Queued', 'In Progress', 'Blocked', 'Completed']);
});

test('bad input is refused', () => {
  assert.throws(() => createTask({ title: 'x', agent: 'Nobody' }), /Unknown employee/);
  assert.throws(() => createTask({ title: 'x', agent: 'Mara', priority: 'Huge' }), /Priority/);
  assert.throws(() => setStatus('OS-9999', 'Completed'), /not found/);
});

test('without the AI model, AI employees block with a clear reason', async () => {
  const t = createTask({ title: 'Write 3 LinkedIn posts', agent: 'Elina' });
  await tick();
  const after = getTask(t.task_id);
  assert.equal(after.status, 'Blocked');
  assert.match(after.blocked_reason, /needs the AI model/);
});

test('approving a brand kit queues the site build for Arturs', () => {
  const parent = createTask({ title: 'Brand kit for Test Cafe', agent: 'Liva' });
  const kit = addOutput({ task_id: parent.task_id, agent: 'Liva', kind: 'brand_kit', title: 'Brand kit: Test Cafe', client_slug: 'test-cafe' });
  const { created } = decide(kit.id, 'approve');
  assert.equal(created.agent, 'Arturs');
  assert.equal(created.parent_task_id, parent.task_id);
  assert.throws(() => decide(kit.id, 'approve'), /already approved/);
});

test('sending back requires a comment and creates a redo task', () => {
  const parent = createTask({ title: 'Posts', agent: 'Elina' });
  const post = addOutput({ task_id: parent.task_id, agent: 'Elina', kind: 'post', title: 'Launch post', platform: 'LinkedIn', body: 'Hello' });
  assert.throws(() => decide(post.id, 'reject'), /Say what to change/);
  const { created } = decide(post.id, 'reject', 'Shorter please');
  assert.equal(created.agent, 'Elina');
  assert.match(created.description, /Shorter please/);
});

test('reports and chat tools agree with the database', () => {
  upsertLead({ name: 'Test Bakery', category: 'bakery', email: 'x@example.com', source: 'OpenStreetMap', source_ref: 'osm:node/1' });
  const dup = upsertLead({ name: 'Test Bakery', category: 'bakery', source: 'OpenStreetMap', source_ref: 'osm:node/1' });
  assert.equal(dup.created, false);
  const post = addOutput({ agent: 'Elina', kind: 'post', title: 'Published one', platform: 'Instagram', body: 'x' });
  decide(post.id, 'approve');
  decide(post.id, 'mark_published');

  const rep = agencyReport('day');
  const overview = runTool('get_overview', {}, {});
  assert.deepEqual(overview.task_counts, countByStatus());
  assert.equal(overview.today.leads, 1);
  assert.equal(rep.totals.leads, 1);

  const leads = runTool('get_leads', { period: 'today' }, {});
  assert.equal(leads.count, 1);
  assert.equal(leads.leads[0].name, 'Test Bakery');

  const posts = runTool('get_posts', { period: 'today' }, {});
  assert.equal(posts.published_count, 1);
  assert.deepEqual(posts.published_by_platform, { Instagram: 1 });

  const blocked = runTool('list_tasks', { status: 'Blocked' }, {});
  assert.equal(blocked.count, listTasks({ status: 'Blocked' }).length);

  const week = runTool('employee_report', { period: 'week' }, {});
  const oskars = week.employees.find((e) => e.employee === 'Oskars');
  assert.equal(oskars.completed, 1);

  const made = runTool('create_task', { agent: 'Elina', title: 'Write 3 LinkedIn posts about our new service', description: 'x', priority: 'Medium', deadline: '2026-11-24' }, { assignedBy: 'Boss (chat)' });
  assert.equal(getTask(made.created.task_id).assigned_by, 'Boss (chat)');

  assert.match(reportCsv(rep), /Test Bakery/);
  const brief = buildBriefFromDb();
  assert.match(brief.html, /Leads found: <b>1<\/b>/);
});
