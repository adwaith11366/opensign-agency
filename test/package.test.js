// One search -> email, message and demo website per business; the Boss's edits; mail list, sheet rows and brief.
process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'groq';
process.env.GROQ_API_KEY = 'test-only';
process.env.DATA_DIR = './out/test-package';
process.env.OVERPASS_URL = 'https://overpass.invalid/api';
process.env.PUBLIC_URL = 'https://agency.example';
process.env.MAIL_WEBHOOK_URL = 'https://mail.invalid/exec';
process.env.MAIL_WEBHOOK_SECRET = 'test-only-secret-0123456789';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { parseHours, hoursLines } = await import('../src/employees/facts.js');
const { finishText } = await import('../src/employees/prospects.js');
const { runAndris } = await import('../src/employees/andris.js');
const { runElina } = await import('../src/employees/elina.js');
const { runArturs } = await import('../src/employees/arturs.js');
const { runJanis } = await import('../src/employees/janis.js');
const { createTask, listTasks, getTask } = await import('../src/workflow/tasks.js');
const { decide } = await import('../src/workflow/approvals.js');
const { sendOutput, collectReplies } = await import('../src/workflow/mailbox.js');
const { packageReport } = await import('../src/workflow/packages.js');
const { listWebsites, editWebsite } = await import('../src/workflow/websites.js');
const { mailbook } = await import('../src/workflow/mailbook.js');
const { tabRows, MAIL_TAB, SITES_TAB } = await import('../src/ledger/tabs.js');
const { buildBriefFromDb } = await import('../src/reports/brief-service.js');
const { SITES_DIR } = await import('../src/employees/common.js');
const { getLead, listOutputs, getOutput } = await import('../src/db/records.js');

test('opening hours become days and bookable times, odd forms do not', () => {
  const w = parseHours('Mo-Fr 08:00-20:00; Sa,Su 10:00-18:00; PH off');
  assert.deepEqual(w[1], [['08:00', '20:00']]);
  assert.deepEqual(w[0], [['10:00', '18:00']]);
  assert.deepEqual(parseHours('Mo-Fr 08:00-12:00,13:00-17:00, Sa 9:00-12:00')[6], [['09:00', '12:00']]);
  assert.deepEqual(parseHours('Fr-Mo 10:00-12:00').map((d) => d.length), [1, 1, 0, 0, 0, 1, 1]);
  assert.equal(hoursLines(parseHours('Tu-Su 10:00-18:00'))[0], 'Monday: Closed');
  assert.equal(parseHours('sunrise-sunset'), null);
  assert.equal(parseHours('Mo-Fr 08:00+'), null);
  assert.equal(parseHours('Mo-Fr 99:00-20:00'), null);
  assert.equal(parseHours(''), null);
});

test('a stand-in subject is replaced', async () => {
  const { goodSubject } = await import('../src/employees/prospects.js');
  for (const s of ['MISSING', '', 'N/A', '[Subject]', 'TBD', 'undefined']) assert.equal(goodSubject(s, 'About the demo'), 'About the demo', s);
  assert.equal(goodSubject('A free demo for Ziedonis', 'x'), 'A free demo for Ziedonis');
});

test('the demo link appears once and the opt-out is always there', () => {
  const t = finishText('See {{DEMO_LINK}} or DEMO_LINK', 'https://x.lv/a');
  assert.equal(t.split('https://x.lv/a').length, 2);
  assert.match(t, /no thanks/);
  assert.match(finishText('Hello', 'https://x.lv/a'), /https:\/\/x\.lv\/a/);
});

const elements = [
  { type: 'node', id: 1, lat: 56.95, lon: 24.1, tags: { amenity: 'cafe', name: 'Solo Test', phone: '+371 20000001', email: 'hi@gmail.com', 'addr:street': 'Testa iela', 'addr:housenumber': '1', opening_hours: 'Mo-Fr 08:00-20:00' } },
  { type: 'node', id: 2, lat: 56.95, lon: 24.1, tags: { amenity: 'cafe', name: 'Duo Test', phone: '+371 20000002' } },
];
let lazy = true; // the AI's first website answer is full of placeholders
let sentMail = [];
let replies = [];
let janis = null;
function net(t) {
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const u = String(url);
    if (u.includes('overpass.invalid')) return new Response(JSON.stringify({ elements }));
    if (u.includes('api.openstreetmap.org')) return new Response(JSON.stringify({ elements: [elements.find((e) => u.endsWith(`/${e.id}.json`))] }));
    if (u.includes('mail.invalid')) {
      const b = JSON.parse(o.body);
      if (b.action === 'replies') return new Response(JSON.stringify({ ok: true, replies }));
      sentMail.push(b);
      return new Response(JSON.stringify({ ok: true, to: b.to, test: false, threadId: 'th1', messageId: 'ms1' }));
    }
    if (!u.includes('groq.com')) throw new Error('offline');
    const b = JSON.parse(o.body);
    const props = b.response_format.json_schema.schema.properties;
    const ids = [...b.messages[1].content.matchAll(/lead_id (\d+)/g)].map((m) => Number(m[1]));
    const words = lazy && props.heroTitle ? '[Tagline]' : 'Coffee <b>here</b>';
    if (props.heroTitle) lazy = false;
    const two = (t) => [{ title: `${t} one`, text: 'A first step.' }, { title: `${t} two`, text: 'A second step.' }, { title: `${t} three`, text: 'A third step.' }, { title: `${t} four`, text: 'A fourth step.' }];
    const answer = props.categories ? { categories: ['cafe'], district: 'Riga', count: 10 }
      : props.heroTitle ? { eyebrow: 'Cafe · Testa iela', heroTitle: words, heroSub: 'Coffee and cake.', heroLate: 'Come in.', heroButton: 'See the menu', marquee1: ['Coffee', 'Cake', 'Tea'], marquee2: ['Riga', 'Testa iela', 'Daily'], storyHead: 'A cafe on Testa iela.', storyLead: 'Coffee and cake. Open on weekdays.', typewriter: ['Coffee.', 'Cake.'], processEyebrow: 'A visit', processHead: 'Four steps.', process: two('Step'), signaturesHead: 'Four things.', signatures: two('Coffee'), menuHead: 'The menu.', trailHead: 'Look around.', reserveHead: 'Save a seat.', reserveLead: 'Pick a time.', visitHead: 'Come by.', sampleMenu: [{ category: 'Coffee', items: [{ name: 'Espresso', desc: 'Short and strong.', tags: [] }] }] }
        : props.items?.items?.properties?.email ? { items: ids.map((id) => ({ lead_id: id, subject: 'A demo for you', email: 'Hello, see DEMO_LINK', message: 'Hi DEMO_LINK' })) }
          : props.questions ? { summary: 'A site with their menu and a catering section.', order: ['story', 'menu', 'signatures', 'reserve'], hidden: ['trail'], custom: [{ title: 'Catering', eyebrow: 'For offices', kind: 'list', nav: 'Catering', text: '', items: [{ title: 'Office lunch', text: 'For teams of ten or more.' }] }], questions: ['How many people can you cater for?'] }
          : props.looks ? { looks: ids.map((id) => ({ lead_id: id, look: 'brunch', reason: 'it fits' })) }
            : props.reply ? { reply: 'We open at 08:00.', booking_complete: true, name: 'A', contact: 'a@b.lv', when: 'today', party_size: '2' }
              : props.intent ? janis : {};
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  });
}
let project;
const pack = () => packageReport({ projectId: project.id });
/** Let the worker run every queued task, as the server does. */
async function drain() {
  const { tick } = await import('../src/workflow/worker.js');
  for (let i = 0; i < 40 && listTasks({ status: 'Queued' }).length; i++) await tick();
}
const solo = () => pack().find((p) => p.lead.name === 'Solo Test');

test('one task to Mara: a project, and all 8 employees work on every shop', async (t) => {
  net(t);
  const root = createTask({ title: 'Find me 10 cafes', agent: 'Mara' });
  await drain();
  const { listProjects, projectDetail } = await import('../src/workflow/projects.js');
  project = listProjects().find((x) => x.task_id === root.task_id);
  assert.ok(project);
  const d = projectDetail(project.id);
  assert.deepEqual([...new Set(d.tasks.map((x) => x.agent))].sort(), ['Andris', 'Arturs', 'Elina', 'Janis', 'Liva', 'Mara', 'Oskars', 'Rita']);
  assert.ok(d.tasks.every((x) => x.status === 'Completed'), JSON.stringify(d.tasks));
  assert.equal(getTask(root.task_id).status, 'Completed');
  assert.equal(d.shops.length, 2);
  assert.equal(d.project.status, 'Ready for you');
  assert.match(d.log[0].note, /Ready for you\. 2 of 10 shops found/);
  assert.ok(d.log.some((x) => x.actor === 'Mara' && /Andris searches now/.test(x.note)));
  const s = d.shops.find((x) => x.lead.name === 'Solo Test');
  assert.deepEqual([s.look, s.email, s.message, s.website, s.chatbot, s.followup], ['brunch', 'Waiting for approval', 'Waiting for approval', 'Waiting for approval', 'Added', 'Waiting for approval']);
  assert.equal(d.shops.find((x) => x.lead.name === 'Duo Test').followup, '-');
  assert.ok(['OK', 'Problems found'].includes(s.checked));
  const p = solo();
  const { tabRows: rows, PROJECTS_TAB } = await import('../src/ledger/tabs.js');
  assert.ok(rows()[PROJECTS_TAB].some((r) => r[4] === 'Solo Test' && r[8] === 'hi@gmail.com' && r[13] === 'brunch'));
  assert.equal(p.email.status, 'draft');
  assert.match(p.email.body, new RegExp(`https://agency.example/sites/${p.site.client_slug}/`));
  assert.equal(pack().find((x) => x.lead.name === 'Duo Test').email, null);
  assert.ok(pack().every((x) => x.message && x.site));
  const html = readFileSync(join(SITES_DIR, p.site.client_slug, p.site.path.split('/').pop()), 'utf8');
  assert.match(html, /Concept site prepared for Solo Test by OpenSign AI, not affiliated/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /Mon–Fri 08:00 – 20:00/);
  assert.match(html, /id="reserveForm"/);
  assert.match(html, /family=Young\+Serif/); // Liva's look
  assert.match(html, /\/tpl\/cinematic\/js\/chatbot\.js/);
  assert.match(html, /images\.unsplash\.com\/photo-/);
  assert.match(html, /Sample menu/);
  assert.ok(!html.includes('<b>here</b>') && !/Halden|\$\d/.test(html));
  const spec = JSON.parse(p.site.body);
  assert.equal(spec.template, 'cinematic');
  assert.ok(spec.sources.filter((x) => x.src).every((x) => x.by && x.source));
  assert.match(p.qa.title, /^OK/, p.qa.body);
  // Running every task again makes nothing twice.
  const before = listOutputs({ limit: 1000 }).length;
  for (const k of d.tasks.filter((x) => x.agent === 'Elina' || x.agent === 'Arturs')) await (k.agent === 'Elina' ? runElina(getTask(k.task_id)) : runArturs(getTask(k.task_id)));
  assert.equal(listOutputs({ limit: 1000 }).length, before);
});

test('"list only" prepares nothing', async (t) => {
  net(t);
  elements.push({ type: 'node', id: 3, lat: 56.9, lon: 24.1, tags: { amenity: 'cafe', name: 'Trio Test', phone: '+371 20000003' } });
  const s = createTask({ title: 'Find 10 cafes, list only', agent: 'Andris' });
  await runAndris(s);
  assert.equal(listTasks({ parent: s.task_id }).length, 0);
});

test('the email waits for its website, and approving a found demo starts no chatbot', async (t) => {
  net(t);
  const p = solo();
  decide(p.email.id, 'approve');
  await assert.rejects(sendOutput(p.email.id), /Approve its demo website first/);
  const kept = getOutput(p.site.id).path;
  assert.match(kept, /draft-/);
  assert.equal(decide(p.site.id, 'approve').created, null);
  assert.equal(existsSync(join(SITES_DIR, p.site.client_slug, 'index.html')), true);
  decide(p.followup.id, 'approve');
  await assert.rejects(sendOutput(p.followup.id), /Send the first email before the follow-up/);
  await sendOutput(p.email.id);
  await assert.rejects(sendOutput(p.followup.id), /Wait until/);
  assert.equal(sentMail.length, 1);
  assert.equal(sentMail[0].to, 'hi@gmail.com');
  assert.equal(mailbook().find((m) => m.output_id === p.email.id).status, 'Sent');
});

test('the Boss can edit a website, and the live page changes', () => {
  const w = listWebsites().find((x) => x.name === 'Solo Test');
  assert.equal(w.state, 'Online');
  editWebsite(w.id, { name: 'Solo <Renamed>', menu: [{ category: 'Cakes', items: [{ name: 'Cake', desc: 'x', price: '3' }] }], menuSample: false, hours: { 1: { open: '09:00', close: '17:00' } }, colors: { accent: '#112233', bg: 'bad' } });
  const html = readFileSync(join(SITES_DIR, w.slug, 'index.html'), 'utf8');
  assert.match(html, /<title>Solo &lt;Renamed&gt;/);
  assert.match(html, /"price":3/);
  assert.match(html, /--accent:#112233/);
  assert.match(html, /Mon 09:00 – 17:00/);
  assert.ok(!html.includes('Sample menu'));
  assert.equal(listWebsites().find((x) => x.id === w.id).name, 'Solo <Renamed>');
  assert.throws(() => editWebsite(w.id, { hours: { 1: { open: '9am', close: '5pm' } } }), /HH:MM/);
  assert.throws(() => editWebsite(w.id, { name: '' }), /needs a name/);
});

test('a reply is in the mail list, the sheet and the brief; a yes gets every question', async (t) => {
  net(t);
  replies = [{ messageId: 'r1', threadId: 'th1', from: 'Owner <hi@gmail.com>', at: new Date().toISOString(), text: 'Yes, tell me more <img src=x>' }];
  assert.equal(await collectReplies(), 1);
  const got = mailbook().filter((m) => m.box === 'received');
  assert.equal(got.length, 1);
  assert.equal(got[0].business, 'Solo Test');
  const rows = tabRows();
  assert.ok(rows[MAIL_TAB].some((r) => r[0] === 'Made, not sent' && r[5] === 'Follow-up email'));
  assert.ok(rows[MAIL_TAB].some((r) => r[0] === 'Received' && r[7].startsWith('Yes, tell me more')));
  assert.ok(rows[MAIL_TAB].some((r) => r[0] === 'Sent' && r[4] === 'hi@gmail.com'));
  assert.ok(rows[SITES_TAB].some((r) => r[0] === 'Solo <Renamed>' && r[2] === 'Online'));
  const brief = buildBriefFromDb();
  assert.match(brief.html, /Client replies, last 24 hours \(1\)/);
  assert.match(brief.html, /Yes, tell me more &lt;img/);
  assert.match(brief.text, /EMAILS SENT, LAST 24 HOURS \(1\)/);
  janis = { business_name: '', lead_id: 0, intent: 'yes', summary: 's', reply_subject: 'Re', reply_body: 'Thank you for your answer. The questions below will help us build it.', requested_changes: '', requirements: { business_type: '', wants: [], pages: [], booking: '', opening_hours: '', items: [], address: '', phone: '', languages: [], content_available: '', budget: '', deadline: '', notes: '' }, missing_info: [] };
  const task = listTasks({ q: 'Reply from Solo' })[0];
  await runJanis(getTask(task.task_id));
  const answer = listOutputs({ kind: 'reply' })[0];
  assert.match(answer.body, /1\. What should the website do/);
  assert.match(answer.body, /13\. /);
  assert.equal(answer.client_slug, solo().site.client_slug);
});

test('any task about businesses starts the workflow, whoever gets it; other work does not', async () => {
  const { takeIntoWorkflow } = await import('../src/workflow/intake.js');
  const go = (agent, title, extra = {}) => takeIntoWorkflow(createTask({ agent, title, ...extra }));
  for (const [agent, title] of [['Mara', 'Find 12 cafes'], ['Elina', 'Write emails to 5 hair salons in Teika'], ['Arturs', 'Make websites for 8 dentists'], ['Janis', 'Get me 3 restaurants']]) {
    const t = createTask({ agent, title });
    assert.match(takeIntoWorkflow(t).summary, /Started project \d+/, title);
    assert.equal(getTask(t.task_id).project_id, t.project_id);
    takeIntoWorkflow(t); // Retry starts no second search
    assert.deepEqual(listTasks({ parent: t.task_id }).map((x) => [x.agent, x.title]), [['Andris', title]]);
  }
  assert.match(go('Arturs', 'Build a website for Trio Test').summary, /Preparing .* Trio Test/);
  for (const [agent, title] of [['Elina', 'Write 3 LinkedIn posts about cafes'], ['Oskars', 'Check 5 cafe websites'], ['Mara', 'Find 10 cafes and write 3 LinkedIn posts'], ['Liva', 'Brand kit for a cafe'], ['Andris', 'Find 10 cafes'], ['Mara', 'Daily brief']]) assert.equal(go(agent, title), null, title);
  assert.equal(go('Elina', 'Find 10 cafes', { parentTaskId: 'OS-0001' }), null);
  assert.equal(go('Elina', 'Find 10 cafes', { assignedBy: 'Mara' }), null);
});

test('a client workspace: nothing is built before approval, then their site, QR menu and real orders', async (t) => {
  net(t);
  const ws = await import('../src/workflow/workspaces.js');
  const { saveDetails } = await import('../src/employees/sitebuild.js');
  const { addPhoto } = await import('../src/photos/library.js');
  const lead = pack().find((x) => x.lead.name === 'Duo Test').lead;
  const w = ws.ensureWorkspace(lead.id);
  assert.equal(w.status, 'Collecting');
  saveDetails(lead.id, { menu: [{ category: 'Coffee', items: [{ name: 'Espresso', desc: 'Short', price: '2.5' }, { name: 'Latte', price: '3.8' }] }] });
  addPhoto({ leadId: lead.id, role: 'menu', alt: 'Espresso', dataUrl: 'data:image/jpeg;base64,/9j/AAAA', source: 'owner' });
  addPhoto({ leadId: lead.id, role: 'interior', alt: 'Room', dataUrl: 'data:image/jpeg;base64,/9j/AAAA', source: 'owner' });
  ws.updateWorkspace(w.id, { deliverables: { website: true, landing: true, ordering: true }, wishes: { colors: ['#c8102e'], style: 'cream', notes: 'They want catering for offices.' } });
  assert.throws(() => ws.approveBuild(w.id), /plan first/);
  assert.equal(listTasks({ q: 'Build the client project' }).length, 0);
  const planned = await ws.proposePlan(w.id);
  assert.equal(planned.status, 'Plan ready');
  assert.deepEqual(planned.plan.custom.map((s) => s.id), ['x1']);
  assert.ok(planned.plan.order.includes('x1'));
  const task = ws.approveBuild(w.id);
  assert.equal(ws.getWorkspace(w.id).status, 'Building');
  await drain();
  assert.equal(getTask(task.task_id).status, 'Completed', getTask(task.task_id).blocked_reason);
  const r = ws.getWorkspace(w.id);
  assert.equal(r.status, 'Review');
  const read = (p) => readFileSync(join(SITES_DIR, r.extra.slug, p.split('/').pop()), 'utf8');
  const site = read(r.previews.website);
  assert.match(site, /Catering/);
  assert.match(site, /Office lunch/);
  assert.match(site, /--accent:#c8102e/);
  assert.ok(!site.includes('id="trail"'));
  assert.match(site, /"price":2\.5/);
  const menu = read(r.previews.menu);
  assert.match(menu, /\/media\/[0-9a-f]{32}/); // the dish photo
  assert.match(menu, /Try a demo order/);
  assert.ok(read(r.previews.landing).includes('Catering'));
  assert.throws(() => ws.placeOrder(r.extra.slug, { items: [{ id: '0-0', q: 1 }], name: 'Anna' }), /not open/);
  assert.match(ws.finalTouch(w.id).text, /They want catering for offices/);
  const pub = ws.publishWorkspace(w.id);
  assert.equal(pub.status, 'Published');
  assert.ok(!readFileSync(join(SITES_DIR, r.extra.slug, 'menu.html'), 'utf8').includes('Demo menu'));
  // Prices come from the published menu, not from the visitor.
  const o = ws.placeOrder(r.extra.slug, { items: [{ id: '0-0', q: 2 }, { id: '0-1', q: 1 }, { id: '9-9', q: 5 }], name: 'Anna', where: 'table', table: '4', price: 0 });
  assert.equal(o.total, 8.8);
  assert.equal(ws.listOrders(r.extra.slug)[0].table_no, '4');
  assert.throws(() => ws.placeOrder(r.extra.slug, { items: [], name: 'Anna' }), /empty/);
});

test('"no thanks" takes the demo offline', async (t) => {
  net(t);
  replies.push({ messageId: 'r2', threadId: 'th1', from: 'hi@gmail.com', at: new Date().toISOString(), text: 'No thanks' });
  await collectReplies();
  const w = listWebsites().find((x) => x.name === 'Solo <Renamed>');
  assert.equal(getLead(w.lead_id).status, 'Do not contact');
  assert.equal(w.online, false);
});
