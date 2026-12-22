// Ready to launch and Send all approved: nothing goes to a business until the Boss confirms twice; the Gmail
// script's test mode is caught before going live; the queue keeps to the daily limit and can be stopped.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-launch';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';
process.env.SEND_PAUSE_MS = '0';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const { createApp } = await import('../src/server/app.js');
const { upsertLead, addOutput, getOutput } = await import('../src/db/records.js');
const { db } = await import('../src/db/index.js');
const { processQueue } = await import('../src/workflow/launch.js');
const { refreshMailStatus } = await import('../src/workflow/mailbox.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
// A stand-in for the Gmail script, with its LIVE switch and daily limit.
const gmail = { live: true, limit: 5, today: 0 };
const sent = [];
const script = createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    const m = JSON.parse(b);
    res.setHeader('Content-Type', 'application/json');
    if (m.action === 'status') return res.end(JSON.stringify({ ok: true, live: gmail.live, limit: gmail.limit, sentToday: gmail.today }));
    if (m.action !== 'send') return res.end(JSON.stringify({ ok: true, messages: [] }));
    if (gmail.today >= gmail.limit) return res.end(JSON.stringify({ ok: false, error: `The daily limit of ${gmail.limit} emails is reached.` }));
    gmail.today++;
    sent.push({ ...m, test: !gmail.live });
    res.end(JSON.stringify({ ok: true, to: gmail.live ? m.to : 'boss@agency.example', test: !gmail.live, threadId: 't', messageId: `m${sent.length}` }));
  });
}).listen(0, '127.0.0.1');
await new Promise((r) => script.once('listening', r));
process.env.MAIL_WEBHOOK_URL = `http://127.0.0.1:${script.address().port}/`;
process.env.MAIL_WEBHOOK_SECRET = 'test-only-mail-secret-0123456789';
after(() => { server.close(); script.close(); });

const boss = (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: 'test-only-password' }) })).headers.get('set-cookie').split(';')[0];
const call = (path, body) => fetch(base + path, body ? { method: 'POST', headers: { cookie: boss, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { cookie: boss } });
const api = (path, body) => call(path, body).then((r) => r.json());

// Seven businesses with a first email: six approved, one still waiting for approval.
const emails = [];
for (let i = 1; i <= 7; i++) {
  const lead = upsertLead({ name: `Cafe ${i}`, category: 'cafe', city: 'Liepāja', source: 'test', source_ref: `l${i}`, email: `cafe${i}@example.lv` }).lead;
  emails.push(addOutput({ task_id: null, agent: 'elina', kind: 'outreach', title: `First email to Cafe ${i}`, body: `Subject: Hello Cafe ${i}\n\nHello, we made a demo for you.`, lead_id: lead.id, status: i === 7 ? 'draft' : 'approved' }));
}

test('Ready to launch lists each business, what is ready and what is missing', async () => {
  const r = await api('/api/launch');
  assert.equal(r.rows.length, 7);
  assert.equal(r.totals.waiting, 7, 'no demo websites yet');
  const seven = r.rows.find((x) => x.lead.name === 'Cafe 7');
  assert.deepEqual(seven.missing, ['demo website not made yet', 'first email waiting for your approval']);
  assert.equal(seven.lead.city, 'Liepāja');
  // With a demo website approved, a business with an approved email is ready.
  const one = emails[0];
  addOutput({ task_id: null, agent: 'arturs', kind: 'site', title: 'Site', body: '{}', path: '/sites/cafe-1/', lead_id: one.lead_id, client_slug: 'cafe-1', status: 'approved' });
  const again = await api('/api/launch');
  assert.equal(again.totals.ready, 1);
  assert.equal(again.rows[0].lead.name, 'Cafe 1', 'ready ones first');
  assert.equal(again.rows[0].to, 'cafe1@example.lv');
});

test('one email is sent only after the second confirmation', async () => {
  const r = await call(`/api/outputs/${emails[0].id}/send`, {});
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Confirm twice/);
  assert.equal(sent.length, 0, 'nothing went out');
  const ok = await api(`/api/outputs/${emails[0].id}/send`, { confirm: 'SEND' });
  assert.equal(ok.to, 'cafe1@example.lv');
  assert.equal(sent.length, 1);
  assert.equal(getOutput(emails[0].id).status, 'sent');
});

test('going live while the Gmail script is in test mode needs a second, typed confirmation', async () => {
  gmail.live = false;
  const r = await call('/api/demo-mode', { on: false, password: 'test-only-password' });
  assert.equal(r.status, 409);
  const body = await r.json();
  assert.equal(body.warning, 'gmail_test_mode');
  assert.match(body.error, /LIVE = false/);
  const anyway = await call('/api/demo-mode', { on: false, password: 'test-only-password', acceptTestMode: 'TEST MODE' });
  assert.equal(anyway.status, 200);
  // And Send all refuses while the script would only send to the Boss.
  const list = await api('/api/launch/sendable');
  const refused = await api('/api/launch/send-all', { confirm: 'SEND', count: list.length });
  assert.match(refused.error, /still in test mode/);
  gmail.live = true;
  await refreshMailStatus();
});

test('Send all approved: confirmed twice, only approved emails, within the daily limit, and it can be stopped', async () => {
  const list = await api('/api/launch/sendable');
  assert.deepEqual(list.map((x) => x.to), ['cafe2@example.lv', 'cafe3@example.lv', 'cafe4@example.lv', 'cafe5@example.lv', 'cafe6@example.lv'], 'the sent one and the unapproved one are not in it');
  // Without the typed word, or with a count that no longer matches, nothing is queued.
  assert.match((await api('/api/launch/send-all', { count: list.length })).error, /Type SEND/);
  assert.match((await api('/api/launch/send-all', { confirm: 'SEND', count: 3 })).error, /list changed/);
  assert.equal(sent.length, 1);
  // In demo mode it refuses outright.
  process.env.DEMO_MODE = 'on';
  assert.match((await api('/api/launch/send-all', { confirm: 'SEND', count: list.length })).error, /demo mode/);
  process.env.DEMO_MODE = 'off';
  // The limit is 5 a day and 1 went already: 4 go today, 1 waits for tomorrow.
  const q = await api('/api/launch/send-all', { confirm: 'SEND', count: list.length });
  assert.equal(q.queued, 5);
  await processQueue();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(sent.length, 5);
  assert.deepEqual(sent.slice(1).map((m) => m.to), ['cafe2@example.lv', 'cafe3@example.lv', 'cafe4@example.lv', 'cafe5@example.lv']);
  const st = (await api('/api/launch')).queue;
  assert.equal(st.queued, 1, 'one waits for tomorrow');
  assert.equal(st.waitingForTomorrow, true);
  assert.equal(getOutput(emails[6].id).status, 'draft', 'the unapproved one never went');
  // Stopping leaves it approved, out of the queue.
  const stop = await api('/api/launch/stop', {});
  assert.equal(stop.stopped, 1);
  assert.equal(getOutput(emails[5].id).status, 'approved');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM send_queue WHERE status = 'queued'").get().n, 0);
});
