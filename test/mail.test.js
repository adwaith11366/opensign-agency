// Client email: the Google script (in a sandbox with a fake Gmail), sending rules, replies and opt-outs.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'groq';
process.env.GROQ_API_KEY = 'test-only';
process.env.DATA_DIR = './out/test-mail';
process.env.MAIL_WEBHOOK_URL = 'https://mail.invalid/exec';
process.env.MAIL_WEBHOOK_SECRET = 'test-only-secret-0123456789';
process.env.PUBLIC_URL = 'https://agency.example';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { upsertLead, getLead, addOutput, getOutput, listOutputs } = await import('../src/db/records.js');
const { decide } = await import('../src/workflow/approvals.js');
const { sendOutput, collectReplies, newText } = await import('../src/workflow/mailbox.js');
const { listTasks, getTask, createTask } = await import('../src/workflow/tasks.js');
const { runJanis } = await import('../src/employees/janis.js');
const { runElina } = await import('../src/employees/elina.js');
const { writeFile, SITES_DIR } = await import('../src/employees/common.js');

let n = 0; // ids never repeat, as in Gmail
function fakeGoogle(live) {
  const props = new Map(), threads = [], labels = new Map(), sent = [];
  const me = 'me@example.com';
  const thread = () => { const t = { id: 't' + ++n, msgs: [], labels: [], getId: () => t.id, getMessages: () => t.msgs, getLabels: () => t.labels, addLabel: (l) => { if (!t.labels.includes(l)) t.labels.push(l); l.threads.add(t); } }; threads.push(t); return t; };
  const msg = (t, from, body) => { const m = { id: 'm' + ++n, getId: () => m.id, getFrom: () => from, isDraft: () => false, isInTrash: () => false, getDate: () => new Date(), getPlainBody: () => body, getThread: () => t, createDraftReply: (x) => ({ send: () => { sent.push({ to: from, text: x, reply: true }); return msg(t, me, x); } }) }; t.msgs.push(m); return m; };
  const P = { getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v), getProperties: () => Object.fromEntries(props) };
  const ctx = vm.createContext({
    Session: { getEffectiveUser: () => ({ getEmail: () => me }) },
    PropertiesService: { getScriptProperties: () => P }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: () => '2026-11-25' }, MailApp: { sendEmail: (m) => sent.push({ ...m, brief: true }) }, UrlFetchApp: {},
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (s) => ({ setMimeType: () => s }) },
    GmailApp: { createDraft: (to, subject, text) => ({ send: () => { sent.push({ to, subject, text }); return msg(thread(), me, text); } }), getThreadById: (id) => threads.find((t) => t.id === id) ?? null, getUserLabelByName: (x) => labels.get(x) ?? null, createLabel: (x) => { const l = { threads: new Set(), getName: () => x, getThreads: () => [...l.threads] }; labels.set(x, l); return l; } },
    Date, JSON, Object, String, Number, Error,
  });
  vm.runInContext(readFileSync('docs/mail-script.gs', 'utf8').replace('PASTE_MAIL_WEBHOOK_SECRET_HERE', process.env.MAIL_WEBHOOK_SECRET).replace('const LIVE = false', 'const LIVE = ' + live), ctx);
  return { post: (o) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ secret: process.env.MAIL_WEBHOOK_SECRET, ...o }) } })), raw: (o) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(o) } })), threads, msg, thread, sent };
}
function net(t, google, ai) {
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const body = JSON.parse(o.body);
    if (String(url).includes('mail.invalid')) return new Response(JSON.stringify(google.raw(body)));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(ai(body)) } }] }));
  });
}
let k = 0;
const lead = (email = `owner${++k}@cafe.example`) => upsertLead({ name: 'Cafe ' + ++k, category: 'cafe', email, source: 'test', source_ref: 'test:' + k, status: 'Draft ready' }).lead;
const draft = (l, body = 'Subject: Hello\n\nWe could not find a website listed for you. Reply no thanks to opt out.', kind = 'outreach') => addOutput({ task_id: createTask({ title: 'x', agent: 'Elina' }).task_id, agent: kind === 'outreach' ? 'Elina' : 'Janis', kind, title: 'm', body, lead_id: l.id, client_slug: 'c' });
const REQ = { business_type: '', wants: [], pages: [], booking: '', opening_hours: '', items: [], address: '', phone: '', languages: [], content_available: '', budget: '', deadline: '', notes: '' };
const janisSays = (intent, extra = {}) => () => ({ business_name: 'X', lead_id: 0, intent, summary: 's', reply_subject: 'Re', reply_body: 'Thank you for your message, we will take care of it soon.', requested_changes: '', requirements: REQ, missing_info: [], ...extra });

test('script: wrong secret, daily limit, no double send, only its own conversations', () => {
  const g = fakeGoogle(true);
  assert.equal(g.raw({ secret: 'nope', action: 'send', key: 1, to: 'a@b.lv', text: 'x' }).ok, false);
  assert.equal(g.post({ action: 'send', key: 1, to: 'a@b.lv, c@d.lv', subject: 's', text: 'x' }).ok, false);
  const first = g.post({ action: 'send', key: 1, to: 'a@b.lv', subject: 's', text: 'x' });
  assert.deepEqual(g.post({ action: 'send', key: 1, to: 'a@b.lv', subject: 's', text: 'x' }).messageId, first.messageId);
  assert.equal(g.sent.length, 1);
  for (let i = 2; i <= 5; i++) assert.equal(g.post({ action: 'send', key: i, to: 'a@b.lv', subject: 's', text: 'x' }).ok, true);
  assert.match(g.post({ action: 'send', key: 6, to: 'a@b.lv', subject: 's', text: 'x' }).error, /daily limit/);
  g.msg(g.thread(), 'friend@private.example', 'private mail');
  g.msg(g.threads[0], 'a@b.lv', 'Yes please');
  assert.deepEqual(g.post({ action: 'replies' }).replies.map((r) => r.text), ['Yes please']);
});

test('test mode never reaches the client, and the message can still be sent for real later', async (t) => {
  const l = lead(); const o = draft(l); decide(o.id, 'approve');
  const g = fakeGoogle(false); net(t, g);
  assert.equal((await sendOutput(o.id)).test, true);
  assert.equal(g.sent[0].to, 'me@example.com');
  assert.equal(getOutput(o.id).status, 'approved');
  assert.equal(getLead(l.id).status, 'Approved to send');
  t.mock.restoreAll(); const live = fakeGoogle(true); net(t, live);
  assert.equal((await sendOutput(o.id)).test, false);
  assert.equal(live.sent[0].to, l.email);
  assert.equal(getOutput(o.id).status, 'sent');
  assert.equal(getLead(l.id).status, 'Contacted');
  await assert.rejects(sendOutput(o.id), /already sent/);
});

test('sending is refused without approval, for bad content, and for people who opted out', async (t) => {
  const g = fakeGoogle(true); net(t, g);
  await assert.rejects(sendOutput(draft(lead()).id), /Approve it first/);
  const go = async (o) => { decide(o.id, 'approve'); return sendOutput(o.id); };
  await assert.rejects(go(draft(lead(), "Subject: x\n\nYou don't have a website.")), /not confirmed/);
  await assert.rejects(go(draft(lead(), 'Subject: x\n\nThe OpenSign Studio team')), /old company name/);
  await assert.rejects(go(draft(lead('a@b.lv; c@d.lv'))), /no single valid email/);
  const l = lead(); await go(draft(l)); await assert.rejects(go(draft(l)), /already got a first message/);
  g.msg(g.threads.at(-1), l.email, 'No thanks.\n\nOn Mon we wrote:\n> hello');
  assert.equal(await collectReplies(), 0);
  assert.equal(getLead(l.id).status, 'Do not contact');
  await assert.rejects(go(draft(l, 'Subject: x\n\nhi', 'reply')), /Do not contact/);
  assert.equal(g.sent.length, 1);
});

test('a reply becomes one Janis task for the right business, and a bare yes asks before building', async (t) => {
  const g = fakeGoogle(true); let ai = janisSays('yes'); net(t, g, () => ai());
  const l = lead(); const o = draft(l); decide(o.id, 'approve'); await sendOutput(o.id);
  g.msg(g.threads.at(-1), 'Owner <' + l.email + '>', 'Yes, tell me more');
  assert.equal(await collectReplies(), 1);
  assert.equal(await collectReplies(), 0);
  const task = listTasks({ q: 'Reply from ' + l.name })[0];
  assert.equal(task.lead_id, l.id);
  await runJanis(task);
  assert.equal(getLead(l.id).status, 'Interested');
  assert.equal(listTasks({ parent: task.task_id }).length, 0);
  const answer = listOutputs({ kind: 'reply', task_id: task.task_id })[0];
  decide(answer.id, 'approve'); await sendOutput(answer.id);
  assert.equal(g.sent.at(-1).reply, true);
  g.msg(g.threads.find((x) => x.msgs.some((m) => m.getPlainBody() === 'Yes, tell me more')), l.email, 'Menu and table booking, open 9-18');
  await collectReplies();
  ai = janisSays('details', { requirements: { ...REQ, wants: ['menu', 'table booking'] } });
  const second = listTasks({ q: 'Reply from ' + l.name })[0];
  await runJanis(second);
  // Nothing is built yet: the details wait in the client's workspace for the Boss to approve a plan.
  assert.deepEqual(listTasks({ parent: second.task_id }).map((x) => x.agent), []);
  const { listWorkspaces, getWorkspace } = await import('../src/workflow/workspaces.js');
  const ws = listWorkspaces().find((x) => x.lead_id === l.id);
  assert.equal(ws.status, 'Collecting');
  assert.ok(getWorkspace(ws.id).messages.some((m) => m.who === 'Janis' && /details/.test(m.text)));
  assert.ok(getWorkspace(ws.id).mail.some((m) => m.who === 'Client' && /table booking/.test(m.text)));
});

test('a changed page stays private until approved, then the demo email has the link', () => {
  const l = lead(); const dir = join(SITES_DIR, 'shop');
  writeFile(dir, 'index.html', 'OLD'); writeFile(dir, 'draft-os-9.html', 'NEW');
  const site = addOutput({ task_id: createTask({ title: 'b', agent: 'Arturs' }).task_id, agent: 'Arturs', kind: 'site', title: 's', client_slug: 'shop', path: '/sites/shop/draft-os-9.html', lead_id: l.id });
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'OLD');
  const { created } = decide(site.id, 'approve');
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'NEW');
  assert.equal(getOutput(site.id).path, '/sites/shop/');
  assert.equal(created.agent, 'Rita');
  const bot = addOutput({ task_id: created.task_id, agent: 'Rita', kind: 'chatbot', title: 'c', client_slug: 'shop' });
  decide(bot.id, 'approve');
  const mail = listOutputs({ kind: 'demo_message' })[0];
  assert.equal(mail.status, 'draft'); assert.equal(mail.lead_id, l.id);
  assert.match(mail.body, /https:\/\/agency\.example\/sites\/shop\//);
});

test('sending back rewrites that same message for the same business', async (t) => {
  net(t, null, () => ({ text: 'Subject: Hi\n\nShorter.' }));
  const l = lead(); const other = lead(); const o = draft(l);
  const { created } = decide(o.id, 'reject', 'Shorter please');
  await runElina(getTask(created.task_id));
  const redone = listOutputs({ task_id: created.task_id })[0];
  assert.equal(redone.lead_id, l.id); assert.equal(redone.kind, 'outreach'); assert.equal(redone.body, 'Subject: Hi\n\nShorter.');
  assert.equal(listOutputs({ kind: 'outreach' }).filter((x) => x.lead_id === other.id).length, 0);
});

test('quoted history is cut off', () => {
  assert.equal(newText('Yes please\r\n\r\nOn Mon, 1 Dec 2026 at 10:00, OpenSign AI wrote:\r\n> Hello'), 'Yes please');
  assert.equal(existsSync('./out/test-mail'), true);
});
