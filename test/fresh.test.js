// Start fresh: businesses with an animated website stay with all of theirs; everything else goes.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-fresh';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { db } = await import('../src/db/index.js');
const { upsertLead, addOutput } = await import('../src/db/records.js');
const { createTask } = await import('../src/workflow/tasks.js');
const ws = await import('../src/workflow/workspaces.js');
const cl = await import('../src/workflow/clients.js');
const { SITES_DIR, writeFile } = await import('../src/employees/common.js');
const { freshPreview, startFresh } = await import('../src/workflow/fresh.js');

const now = new Date().toISOString();
const lead = (name, ref) => upsertLead({ name, category: 'cafe', address: 'Riga', source: 'test', source_ref: ref, email: `${ref}@example.com` }).lead;
const site = (l, slug, template, status = 'approved') => {
  writeFile(join(SITES_DIR, slug), 'index.html', `<h1>${slug}</h1>`);
  return addOutput({ task_id: null, agent: 'arturs', title: 'Site', kind: 'site', client_slug: slug, path: `/sites/${slug}/`, body: JSON.stringify({ template, slug }, null, slug === 'abele' ? 0 : 2), status, lead_id: l.id });
};
const mail = (l, kind) => {
  const o = addOutput({ task_id: null, agent: 'elina', title: 'Email', kind, body: 'Subject: Hi\n\nHello', status: 'sent', lead_id: l.id });
  db.prepare('INSERT INTO sent_messages(output_id, lead_id, to_addr, test, sent_at) VALUES(?,?,?,0,?)').run(o.id, l.id, l.email, now);
  db.prepare('INSERT INTO received_messages(message_id, lead_id, body, test, received_at) VALUES(?,?,?,0,?)').run(`m-${l.id}`, l.id, 'Thanks', now);
};

// A: a real client with an animated website, a workspace, a login, emails and a booking.
const A = lead('Ābele', 'a');
const aSite = site(A, 'abele', 'cinematic');
site(A, 'abele-old', 'simple', 'draft');
const aw = ws.ensureWorkspace(A.id);
db.prepare('UPDATE workspaces SET site_output_id = ?, extra = ? WHERE id = ?').run(aSite.id, JSON.stringify({ slug: 'abele' }), aw.id);
cl.createClientLogin(aw.id);
mail(A, 'outreach');
db.prepare("INSERT INTO bookings(client_slug, name, created_at) VALUES('abele','Guest',?)").run(now);
// B: an old prospect with a plain demo site, emails, a workspace and an order.
const B = lead('Old Bar', 'b');
site(B, 'old-bar', 'simple');
mail(B, 'outreach');
const bw = ws.ensureWorkspace(B.id);
cl.createClientLogin(bw.id);
db.prepare("INSERT INTO orders(client_slug, number, items, total, status, created_at) VALUES('old-bar','1','[]',1,'new',?)").run(now);
// C: found on the map, nothing else. D: an animated site the Boss turned down.
const C = lead('Map Cafe', 'c');
const D = lead('Turned Down', 'd');
site(D, 'turned-down', 'cinematic', 'rejected');
// Tasks, one of them being worked on now, and a project.
const done = createTask({ title: 'Find cafes', agent: 'andris', priority: 'Medium', assigned_by: 'Boss' });
const busy = createTask({ title: 'Write copy', agent: 'elina', priority: 'Medium', assigned_by: 'Boss' });
db.prepare("UPDATE tasks SET status = 'In Progress' WHERE task_id = ?").run(busy.task_id);
db.prepare("INSERT INTO projects(title, status, created_at, updated_at) VALUES('Old project','Done',?,?)").run(now, now);
db.prepare("INSERT INTO chat_messages(thread, role, content, created_at) VALUES('mara','user','hi',?)").run(now);

test('the preview keeps only businesses with an animated website that was not turned down', () => {
  const p = freshPreview();
  const keep = Object.fromEntries(p.leads.map((l) => [l.name, l.keep]));
  assert.deepEqual(keep, { 'Ābele': true, 'Map Cafe': false, 'Old Bar': false, 'Turned Down': false });
  assert.equal(p.totals.working, 1);
});

test('nothing is deleted without the word DELETE', () => {
  assert.throws(() => startFresh({ keepIds: [A.id] }), /Type DELETE/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM leads').get().n, 4);
});

test('starting fresh keeps the ticked businesses with all of theirs, and clears the rest', () => {
  const r = startFresh({ keepIds: [A.id], confirm: 'DELETE' });
  assert.equal(r.kept, 1);
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  assert.deepEqual(db.prepare('SELECT name FROM leads').all().map((l) => l.name), ['Ābele']);
  // A keeps its site, workspace, login, emails and booking; its old plain draft goes.
  assert.equal(n("SELECT COUNT(*) n FROM outputs WHERE kind = 'site'"), 1);
  assert.equal(n('SELECT COUNT(*) n FROM workspaces'), 1);
  assert.equal(n('SELECT COUNT(*) n FROM client_accounts'), 1);
  assert.equal(n('SELECT COUNT(*) n FROM sent_messages WHERE lead_id = ?', A.id), 1);
  assert.equal(n('SELECT COUNT(*) n FROM received_messages'), 1);
  assert.equal(n('SELECT COUNT(*) n FROM bookings'), 1);
  assert.equal(n('SELECT COUNT(*) n FROM orders'), 0);
  assert.ok(existsSync(join(SITES_DIR, 'abele', 'index.html')));
  assert.ok(!existsSync(join(SITES_DIR, 'old-bar')), "a deleted business's pages are gone from disk");
  assert.ok(!existsSync(join(SITES_DIR, 'abele-old')));
  assert.equal(n("SELECT COUNT(*) n FROM files WHERE path LIKE 'sites/old-bar/%'"), 0, 'and from the stored copy');
  assert.equal(n("SELECT COUNT(*) n FROM files WHERE path LIKE 'sites/abele/%'"), 1);
  // Tasks and projects go, except the one being worked on.
  assert.deepEqual(db.prepare('SELECT task_id FROM tasks').all().map((t) => t.task_id), [busy.task_id]);
  assert.equal(n('SELECT COUNT(*) n FROM task_events WHERE task_id = ?', done.task_id), 0);
  assert.equal(n('SELECT COUNT(*) n FROM projects'), 0);
  assert.equal(n('SELECT COUNT(*) n FROM chat_messages'), 1, 'chat stays unless asked');
  assert.ok(ws.getWorkspace(aw.id), 'the kept workspace still opens');
});

test('with nothing ticked, everything goes', () => {
  startFresh({ keepIds: [], clearChat: true, confirm: 'DELETE' });
  for (const t of ['leads', 'outputs', 'workspaces', 'client_accounts', 'sent_messages', 'bookings', 'chat_messages']) assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, 0, t);
});
