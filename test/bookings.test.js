// Bookings: a guest books, the restaurant is emailed to confirm or decline, the guest is emailed, old ones go.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'none';
process.env.DATA_DIR = './out/test-bookings';
process.env.BOSS_USERNAME = 'boss';
process.env.BOSS_PASSWORD = 'test-only-password';
process.env.SESSION_SECRET = 'test-only-secret-0123456789';
process.env.PUBLIC_URL = 'https://agency.example';

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const { createApp } = await import('../src/server/app.js');
const { upsertLead, addOutput } = await import('../src/db/records.js');
const { db } = await import('../src/db/index.js');
const ws = await import('../src/workflow/workspaces.js');
const cl = await import('../src/workflow/clients.js');
const bk = await import('../src/workflow/bookings.js');
const { saveDetails, getDetails } = await import('../src/employees/sitebuild.js');

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
// A stand-in for the email service: records every email.
const mails = [];
const script = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { const m = JSON.parse(b); if (m.action === 'send') mails.push(m); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, to: m.to, test: false, threadId: 't', messageId: `m${mails.length}` })); }); }).listen(0, '127.0.0.1');
await new Promise((r) => script.once('listening', r));
process.env.MAIL_WEBHOOK_URL = `http://127.0.0.1:${script.address().port}/`;
process.env.MAIL_WEBHOOK_SECRET = 'test-only-mail-secret-0123456789';
after(() => { server.close(); script.close(); });
const settle = () => new Promise((r) => setTimeout(r, 150));
const mailTo = (addr) => mails.filter((m) => m.to === addr);

// A live (published) cafe open 09:00-21:00 every day, and a demo site.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/cinematic-spec.json', import.meta.url)));
const open = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: '09:00', close: '21:00' }]));
const live = { ...fixture, slug: 'abele', demo: false, business: { ...fixture.business, name: 'Kafejnīca Ābele', category: 'cafe', hours: open, phone: '+371 2000 0000', address: 'Brīvības iela 1, Rīga' } };
const lead = upsertLead({ name: 'Kafejnīca Ābele', category: 'cafe', address: 'Riga', source: 'test', source_ref: 'b1', email: 'info@abele.lv' }).lead;
const site = addOutput({ task_id: null, agent: 'arturs', kind: 'site', title: 'Site', body: JSON.stringify(live, null, 2), path: '/sites/abele/', lead_id: lead.id, client_slug: 'abele', status: 'approved' });
addOutput({ task_id: null, agent: 'arturs', kind: 'site', title: 'Demo', body: JSON.stringify({ ...live, slug: 'demo-cafe', demo: true }), path: '/sites/demo-cafe/', lead_id: lead.id, client_slug: 'demo-cafe', status: 'approved' });
const w = ws.ensureWorkspace(lead.id);
db.prepare("UPDATE workspaces SET site_output_id = ?, status = 'Published', extra = ? WHERE id = ?").run(site.id, JSON.stringify({ slug: 'abele' }), w.id);
const { email, password } = cl.createClientLogin(w.id, 'owner@abele.lv');
const cookie = (await fetch(base + '/api/client/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).headers.get('set-cookie').split(';')[0];
const client = (path, body) => fetch(base + path, body ? { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { cookie } });

const day = (n) => { const t = new Date(`${bk.today()}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const tomorrow = day(1);
// Each guest from their own address (one address may send 10 bookings in 10 minutes).
let ip = 1;
const book = (body, slug = 'abele') => fetch(`${base}/api/public/booking/${slug}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${ip++}` }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
const guest = (over = {}) => ({ name: 'Anna Bērziņa', email: 'anna@example.com', phone: '+371 2911 2233', date: tomorrow, time: '19:00', guests: 4, notes: 'Window table please', ...over });
const row = (ref) => db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref);

test('a guest books: saved as waiting, the restaurant gets Confirm/Decline, the guest hears it arrived', async () => {
  const r = await book(guest());
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'waiting');
  assert.match(r.body.ref, /^KA-[0-9A-F]{6}$/);
  const b = row(r.body.ref);
  assert.equal(b.date, tomorrow); assert.equal(b.time, '19:00'); assert.equal(b.guests, 4);
  await settle();
  const toOwner = mailTo('owner@abele.lv').at(-1);
  assert.match(toOwner.subject, /New booking request: 4 guests on .* at 19:00/);
  assert.ok(toOwner.text.includes(`https://agency.example/b/${b.token}`));
  assert.match(toOwner.text, /Window table please/);
  const toGuest = mailTo('anna@example.com').at(-1);
  assert.match(toGuest.subject, /We have your booking request: Kafejnīca Ābele/);
  assert.ok(toGuest.text.includes(`https://agency.example/g/${b.guest_token}`));
  assert.doesNotMatch(toGuest.text, new RegExp(b.token), "the guest never gets the restaurant's link");
});

test('wrong requests are refused with a reason the guest understands', async () => {
  assert.match((await book(guest({ date: day(-1) }))).body.error, /already passed/);
  assert.match((await book(guest({ time: '08:00' }))).body.error, /isn't available/);
  assert.match((await book(guest({ time: '20:30' }))).body.error, /isn't available/, 'the last booking is an hour before closing');
  assert.match((await book(guest({ guests: 11 }))).body.error, /1 to 10 guests/);
  assert.match((await book(guest({ email: 'nope' }))).body.error, /email/);
  assert.match((await book(guest({ phone: '12' }))).body.error, /phone/);
  assert.match((await book(guest({ date: day(61) }))).body.error, /60 days ahead/);
  assert.equal((await book(guest(), 'demo-cafe')).status, 409, 'a demo site never takes real bookings');
  assert.equal((await book(guest(), 'no-such-site')).status, 404);
});

test('pressing twice makes one booking; a full time slot is refused and not offered', async () => {
  const n = db.prepare('SELECT COUNT(*) n FROM bookings').get().n;
  const again = await book(guest());
  assert.equal(again.body.status, 'waiting');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bookings').get().n, n, 'no second booking');
  saveDetails(lead.id, { ...getDetails(lead.id), bookings: { maxPerSlot: 1 } });
  const other = await book(guest({ name: 'Jānis', email: 'janis@example.com' }));
  assert.equal(other.status, 409);
  assert.match(other.body.error, /fully booked/);
  const slots = await (await fetch(`${base}/api/public/slots/abele?date=${tomorrow}`)).json();
  assert.ok(!slots.slots.includes('19:00') && slots.slots.includes('18:30'));
  saveDetails(lead.id, { ...getDetails(lead.id), bookings: {} });
});

test("the restaurant's link: opening it changes nothing, the button confirms, the guest is emailed", async () => {
  const b = row((await book(guest({ time: '13:00', email: 'mara@example.com', name: 'Māra' }))).body.ref);
  const page = await (await fetch(`${base}/b/${b.token}`)).text();
  assert.match(page, /Confirm booking/);
  assert.equal(row(b.ref).status, 'waiting', 'email programs that open links confirm nothing');
  const res = await fetch(`${base}/b/${b.token}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'action=confirm&note=See+you+then' });
  assert.match(await res.text(), /Confirmed/);
  assert.equal(row(b.ref).status, 'confirmed');
  const mail = mailTo('mara@example.com').at(-1);
  assert.match(mail.subject, /Your booking is confirmed: Kafejnīca Ābele/);
  assert.match(mail.text, /A note from Kafejnīca Ābele: See you then/);
  const late = await fetch(`${base}/b/${b.token}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'action=decline' });
  assert.equal(late.status, 409, 'a confirmed booking cannot then be declined');
  assert.equal((await fetch(`${base}/b/${'0'.repeat(32)}`)).status, 404);
});

test('the guest cancels with their own link; the restaurant is told', async () => {
  const b = row((await book(guest({ time: '14:00', email: 'karl@example.com', name: 'Karl' }))).body.ref);
  assert.match(await (await fetch(`${base}/g/${b.guest_token}`)).text(), /Cancel my booking/);
  assert.equal((await fetch(`${base}/b/${b.guest_token}`)).status, 404, "the guest's link does not open the restaurant's page");
  await fetch(`${base}/g/${b.guest_token}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'action=cancel' });
  assert.equal(row(b.ref).status, 'cancelled');
  assert.match(mailTo('owner@abele.lv').at(-1).subject, /Cancelled: 4 guests on .* at 14:00/);
});

test('in their workspace the restaurant sees and answers bookings, and only their own', async () => {
  const b = row((await book(guest({ time: '15:00', email: 'liga@example.com', name: 'Līga' }))).body.ref);
  const list = await (await client('/api/client/bookings')).json();
  assert.ok(list.upcoming.some((x) => x.ref === b.ref));
  assert.equal(list.notifyTo, 'owner@abele.lv');
  assert.ok(!('token' in list.upcoming[0]), 'secret links are never sent to the page');
  const r = await (await client(`/api/client/bookings/${b.id}`, { action: 'decline', note: 'We are full that evening' })).json();
  assert.equal(r.upcoming.find((x) => x.ref === b.ref).status, 'declined');
  assert.match(mailTo('liga@example.com').at(-1).text, /cannot take your booking[\s\S]*We are full that evening/);
  // Another business's booking.
  const other = db.prepare("INSERT INTO bookings(client_slug, name, created_at, status, date, time) VALUES('other-place','X',datetime(),'waiting',?, '12:00')").run(tomorrow).lastInsertRowid;
  assert.equal((await client(`/api/client/bookings/${other}`, { action: 'confirm' })).status, 400);
});

test('settings: auto-confirm, a different email for requests, pausing online bookings', async () => {
  const s = await (await client('/api/client/booking-settings', { autoConfirm: true, notifyEmail: 'Bookings@Abele.lv', maxGuests: 6 })).json();
  assert.equal(s.settings.autoConfirm, true);
  assert.equal(s.notifyTo, 'bookings@abele.lv');
  const r = await book(guest({ time: '16:00', email: 'auto@example.com' }));
  assert.equal(r.body.status, 'confirmed');
  await settle();
  assert.match(mailTo('auto@example.com').at(-1).subject, /Your booking is confirmed/);
  assert.match(mailTo('bookings@abele.lv').at(-1).subject, /^New booking: /);
  assert.match((await book(guest({ guests: 7, time: '16:30' }))).body.error, /1 to 6 guests/, 'their largest group counts');
  assert.equal((await client('/api/client/booking-settings', { notifyEmail: 'bad' })).status, 400);
  await client('/api/client/booking-settings', { enabled: false, autoConfirm: false, notifyEmail: '', maxGuests: 10 });
  const paused = await book(guest({ time: '17:00', email: 'late@example.com' }));
  assert.equal(paused.status, 409);
  assert.match(paused.body.error, /not taking bookings online right now/);
  await client('/api/client/booking-settings', { enabled: true });
});

test('pages made before this change still book (their old way of sending)', async () => {
  const r = await book({ name: 'Old Page', contact: 'old@example.com / +371 2000 1111', when: `${tomorrow} 11:00`, party_size: '2', message: '' });
  assert.equal(r.status, 200);
  assert.equal(row(r.body.ref).email, 'old@example.com');
});

test('the Boss sees every booking and can answer too', async () => {
  const boss = (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: 'test-only-password' }) })).headers.get('set-cookie').split(';')[0];
  const all = await (await fetch(base + '/api/bookings', { headers: { cookie: boss } })).json();
  const waiting = all.find((b) => b.status === 'waiting' && b.client_slug === 'abele');
  assert.ok(waiting);
  const r = await fetch(`${base}/api/bookings/${waiting.id}/decide`, { method: 'POST', headers: { cookie: boss, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'confirm' }) });
  assert.equal(r.status, 200);
  assert.equal(bk.bookingById(waiting.id).decided_by, 'boss');
});

test('GDPR: bookings are deleted after the keep period', () => {
  const old = db.prepare("INSERT INTO bookings(client_slug, name, created_at, status, date, time) VALUES('abele','Old Guest',datetime(),'confirmed',?, '12:00')").run(day(-200)).lastInsertRowid;
  const recent = db.prepare("INSERT INTO bookings(client_slug, name, created_at, status, date, time) VALUES('abele','Recent Guest',datetime(),'confirmed',?, '12:00')").run(day(-20)).lastInsertRowid;
  assert.ok(bk.purgeOldBookings() >= 1);
  assert.equal(bk.bookingById(old), null);
  assert.ok(bk.bookingById(recent));
  saveDetails(lead.id, { ...getDetails(lead.id), bookings: { keepDays: 30 } });
  db.prepare('UPDATE bookings SET date = ? WHERE id = ?').run(day(-31), recent);
  bk.purgeOldBookings();
  assert.equal(bk.bookingById(recent), null, "the restaurant's shorter keep period counts");
});

test('one address cannot flood a restaurant with bookings', async () => {
  let last;
  for (let i = 0; i < 11; i++) last = await fetch(`${base}/api/public/booking/abele`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.9.9' }, body: JSON.stringify(guest({ email: `f${i}@example.com`, time: '10:00' })) });
  assert.equal(last.status, 429);
});

test('with a Brevo key, emails go through Brevo from the verified sender, and every email is logged', async () => {
  const got = [];
  const brevo = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push({ key: req.headers['api-key'], body: JSON.parse(b) }); res.statusCode = 201; res.end('{"messageId":"x"}'); }); }).listen(0, '127.0.0.1');
  await new Promise((r) => brevo.once('listening', r));
  const { sendEmail, MailerError } = await import('../src/bridges/mailer.js');
  process.env.BREVO_API_URL = `http://127.0.0.1:${brevo.address().port}/`;
  process.env.BREVO_API_KEY = 'test-only-brevo-key';
  try {
    delete process.env.MAIL_FROM_EMAIL;
    await assert.rejects(sendEmail({ to: 'x@example.com', subject: 'S', text: 'T' }), /MAIL_FROM_EMAIL/);
    process.env.MAIL_FROM_EMAIL = 'bookings@agency.example';
    await sendEmail({ to: 'x@example.com', toName: 'X', subject: 'Hello', text: 'Line one\n\nSee https://agency.example/g/abc', kind: 'test', ref: 'R1' });
    assert.equal(got[0].key, 'test-only-brevo-key');
    assert.deepEqual(got[0].body.sender, { name: 'OpenSign AI', email: 'bookings@agency.example' });
    assert.deepEqual(got[0].body.to, [{ email: 'x@example.com', name: 'X' }]);
    assert.match(got[0].body.htmlContent, /<a href="https:\/\/agency\.example\/g\/abc"/);
    await assert.rejects(sendEmail({ to: 'not-an-address', subject: 'S', text: 'T' }), MailerError);
    const log = db.prepare("SELECT * FROM email_log WHERE ref = 'R1'").get();
    assert.equal(log.status, 'sent'); assert.equal(log.provider, 'brevo');
    assert.ok(!('text' in log), 'the log keeps who and what, not the message');
  } finally {
    delete process.env.BREVO_API_KEY; delete process.env.BREVO_API_URL; delete process.env.MAIL_FROM_EMAIL;
    brevo.close();
  }
});
