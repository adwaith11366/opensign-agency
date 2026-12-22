// The "your website is finished" email: written when the Boss publishes, waits in Approvals, goes out only when sent.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-finished';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';
process.env.PUBLIC_URL = 'https://agency.example';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const { createApp } = await import('../src/server/app.js');
const { upsertLead, addOutput, getOutput } = await import('../src/db/records.js');
const { db } = await import('../src/db/index.js');
const ws = await import('../src/workflow/workspaces.js');
const cl = await import('../src/workflow/clients.js');
const { SITES_DIR, writeFile } = await import('../src/employees/common.js');
const { renderCinematic } = await import('../src/employees/cinematic.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
// A stand-in for the Gmail script: records what it is asked to send.
const sent = [];
const script = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { const m = JSON.parse(b); if (m.action === 'send') sent.push(m); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(m.action === 'status' ? { ok: true, live: true, limit: 5, sentToday: 0 } : { ok: true, to: m.to, test: false, threadId: 't', messageId: `m${sent.length}` })); }); }).listen(0, '127.0.0.1');
await new Promise((r) => script.once('listening', r));
process.env.MAIL_WEBHOOK_URL = `http://127.0.0.1:${script.address().port}/`;
process.env.MAIL_WEBHOOK_SECRET = 'test-only-mail-secret-0123456789';
after(() => { server.close(); script.close(); });

const spec = { ...JSON.parse(readFileSync(new URL('./fixtures/cinematic-spec.json', import.meta.url))), slug: 'laristita' };
const lead = upsertLead({ name: 'Laristita', category: 'cafe', address: 'Riga', source: 'test', source_ref: 'f1', email: 'info@laristita.lv' }).lead;
writeFile(join(SITES_DIR, 'laristita'), 'draft-1.html', renderCinematic(spec));
const o = addOutput({ task_id: null, agent: 'arturs', kind: 'site', title: 'Site', body: JSON.stringify(spec, null, 2), path: '/sites/laristita/draft-1.html', lead_id: lead.id, client_slug: 'laristita', status: 'draft' });
const w = ws.ensureWorkspace(lead.id);
db.prepare("UPDATE workspaces SET site_output_id = ?, status = 'Final touch', extra = ? WHERE id = ?").run(o.id, JSON.stringify({ slug: 'laristita' }), w.id);

const boss = (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: 'test-only-password' }) })).headers.get('set-cookie').split(';')[0];
const api = (path, body) => fetch(base + path, body ? { method: 'POST', headers: { cookie: boss, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { cookie: boss } }).then((r) => r.json());
const finished = () => db.prepare("SELECT * FROM outputs WHERE kind = 'finished_message' AND lead_id = ?").all(lead.id);

test('publishing writes the finished email; it waits for approval and nothing is sent', async () => {
  // The client has a login and a profile with their own email.
  const { email, password } = cl.createClientLogin(w.id, 'owner@laristita.lv');
  const c = (await fetch(base + '/api/client/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).headers.get('set-cookie').split(';')[0];
  await fetch(base + '/api/client/profile', { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName: 'Laura Ozola', contactEmail: 'laura@laristita.lv' }) });
  const before = sent.length;
  await api(`/api/workspaces/${w.id}/publish`, {});
  const [m] = finished();
  assert.equal(m.status, 'draft', 'it waits in Approvals');
  assert.equal(sent.length, before, 'nothing was sent');
  assert.match(m.body, /^Subject: Your website is finished: Laristita/);
  assert.match(m.body, /Hello Laura,/);
  assert.match(m.body, /https:\/\/agency\.example\/sites\/laristita\//);
  assert.match(m.body, /Sign in at https:\/\/agency\.example\/client with owner@laristita\.lv/);
  assert.doesNotMatch(m.body, /password/i, 'never a password in it');
  // Approvals shows who it goes to: the email in their profile.
  const drafts = await api('/api/outputs?status=draft');
  assert.equal(drafts.find((x) => x.id === m.id).send_to, 'laura@laristita.lv');
  assert.ok(ws.getWorkspace(w.id).messages.some((x) => /finished" email\. It waits in Approvals/.test(x.text)));
});

test('publishing again does not leave two; it goes out only after approve and send', async () => {
  await api(`/api/workspaces/${w.id}/publish`, {});
  assert.equal(finished().length, 1);
  const [m] = finished();
  const r = await fetch(`${base}/api/outputs/${m.id}/send`, { method: 'POST', headers: { cookie: boss } });
  assert.equal(r.status, 400, 'not before it is approved');
  await api(`/api/outputs/${m.id}/decide`, { action: 'approve' });
  await api(`/api/outputs/${m.id}/send`, { confirm: 'SEND' });
  assert.equal(sent.at(-1).to, 'laura@laristita.lv');
  assert.match(sent.at(-1).subject, /Your website is finished/);
  assert.equal(getOutput(m.id).status, 'sent');
  // Once sent, publishing again writes a new one rather than touching the sent one.
  await api(`/api/workspaces/${w.id}/publish`, {});
  assert.deepEqual(finished().map((x) => x.status).sort(), ['draft', 'sent']);
});

test('without a client login it goes to the business, and asks them to reply for a workspace', async () => {
  db.prepare('DELETE FROM client_accounts WHERE workspace_id = ?').run(w.id);
  await api(`/api/workspaces/${w.id}/publish`, {});
  const m = finished().find((x) => x.status === 'draft');
  assert.match(m.body, /^Subject: Your website is finished: Laristita\n\nHello,/);
  assert.match(m.body, /Reply to this email and we will set up your own workspace/);
  const drafts = await api('/api/outputs?status=draft');
  assert.equal(drafts.find((x) => x.id === m.id).send_to, 'info@laristita.lv');
});
