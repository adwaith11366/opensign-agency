// Hosted-mode pieces: stored files, the page template, Groq and the mail script. No network.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'groq';
process.env.GROQ_API_KEY = 'test-only';
process.env.DATA_DIR = './out/test-hosting';
process.env.MAIL_WEBHOOK_URL = 'https://mail.invalid/exec';
process.env.MAIL_WEBHOOK_SECRET = 'test-only-secret';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const { writeFile, restoreFiles, SITES_DIR } = await import('../src/employees/common.js');
const { renderSite } = await import('../src/employees/arturs.js');
const ai = await import('../src/ai/index.js');
const { sendMail, emailConfigured } = await import('../src/bridges/email.js');
const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers });

test('files survive a wiped disk', () => {
  const full = writeFile(join(SITES_DIR, 'cafe'), 'index.html', '<h1>hi</h1>');
  rmSync('./out/test-hosting', { recursive: true, force: true });
  assert.equal(existsSync(full), false);
  assert.equal(restoreFiles(), 1);
  assert.equal(readFileSync(full, 'utf8'), '<h1>hi</h1>');
});

test('the page template escapes what the model writes and has the booking form', () => {
  const evil = '</script><script>alert(1)</script>';
  const html = renderSite('cafe', { business_name: evil, lang: 'en', tagline: evil, about: evil, items: [{ name: evil, description: evil, price: evil }], hours: [evil], address: evil, phone: '+371 20000000', email: 'a@example.com' }, { palette: [{ hex: 'red;}' }, { hex: '#D4A373' }], heading_font: 'x"}' });
  assert.equal(html.includes('<script>alert'), false);
  assert.equal((html.match(/<\/script>/g) || []).length, 1);
  assert.match(html, /id="os-booking-form"/);
  assert.match(html, /\/api\/public\/booking\/cafe/);
  new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]); // the page's script parses
});

test('Groq: waits on the minute limit, parses JSON, and runs tools', async (t) => {
  const seen = [];
  const answers = [
    () => reply(429, {}, { 'retry-after': '0.01' }),
    () => reply(200, { choices: [{ message: { content: '{"a":"b"}' } }] }),
    () => reply(200, { choices: [{ message: { tool_calls: [{ id: '1', type: 'function', function: { name: 'list_tasks', arguments: '{"status":"Blocked"}' } }] } }] }),
    () => reply(200, { choices: [{ message: { content: 'One blocked.' } }] }),
    () => reply(429, {}, { 'retry-after': '3600' }),
  ];
  t.mock.method(globalThis, 'fetch', async (url, o) => { seen.push(JSON.parse(o.body)); return answers.shift()(); });
  assert.deepEqual(await ai.generateJson({ system: 's', prompt: 'p', schema: ai.obj({ a: ai.str() }) }), { a: 'b' });
  assert.equal(seen[1].response_format.json_schema.strict, true);
  const calls = [];
  const text = await ai.toolChat({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: [{ name: 'list_tasks', description: 'd', input_schema: { type: 'object', properties: {} } }], runTool: (n, a) => { calls.push([n, a]); return '{}'; } });
  assert.equal(text, 'One blocked.');
  assert.deepEqual(calls, [['list_tasks', { status: 'Blocked' }]]);
  assert.equal(seen[3].messages.at(-1).tool_call_id, '1');
  await assert.rejects(ai.generateText({ system: 's', prompt: 'p' }), /daily AI limit/);
});

test('email goes through the mail script and reports refusals', async (t) => {
  assert.equal(emailConfigured(), true);
  const out = [reply(200, { ok: true, to: 'me@example.com' }), reply(200, { ok: false, error: 'wrong secret' })];
  t.mock.method(globalThis, 'fetch', async () => out.shift());
  assert.deepEqual((await sendMail({ subject: 's', html: 'h', text: 't' })).accepted, ['me@example.com']);
  await assert.rejects(sendMail({ subject: 's' }), /wrong secret/);
});
