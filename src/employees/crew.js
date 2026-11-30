// The rest of the team's part in a project, per group of shops:
// Liva picks each demo's look, Janis writes the follow-up emails, Rita adds a chatbot to each demo,
// Oskars checks every demo website and its messages before the Boss sees them.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aiAvailable, arr, generateJson, obj, str } from '../ai/index.js';
import { db } from '../db/index.js';
import { addOutput, getLead } from '../db/records.js';
import { answerVisitor } from '../chat/visitor.js';
import { BlockedError } from '../workflow/errors.js';
import { leadsOf, nextStage, prospectSlug } from '../workflow/packages.js';
import { SITES_DIR, bossName, outreachLanguage, writeFile } from './common.js';
import { withoutKit } from './kit.js';
import { LOOKS, PLACEHOLDER, defaultLook, finishText, inBatches } from './prospects.js';
import { demoUrl } from '../workflow/packages.js';

export const isLookBatch = (t) => /^Choose the look for/.test(t.title);
export const isFollowupBatch = (t) => /^Write follow-up emails for/.test(t.title);
export const isChatbotBatch = (t) => /^Add chatbots to/.test(t.title);
export const isCheckBatch = (t) => /^Check demo websites for/.test(t.title);

const has = (leadId, kind) => Boolean(db.prepare("SELECT 1 FROM outputs WHERE lead_id = ? AND kind = ? AND status != 'rejected' LIMIT 1").get(leadId, kind));
const link = (task) => `/app#project?id=${task.project_id || ''}`;

// Liva ------------------------------------------------------------------------

export async function chooseLooks(task) {
  const todo = leadsOf(task).filter((l) => !has(l.id, 'look'));
  let picked = {};
  if (todo.length && aiAvailable()) {
    try {
      const out = await withoutKit(() => generateJson({
        system: 'You are Liva, brand designer at OpenSign AI. For each business pick the look that suits it best from the list, by its kind and name. Give one short plain reason.',
        prompt: `Looks: ${Object.entries(LOOKS).map(([k, v]) => `${k} (${v.about})`).join('; ')}\n${todo.map((l) => `- lead_id ${l.id}: ${l.name} (${l.category})`).join('\n')}`,
        schema: obj({ looks: arr(obj({ lead_id: { type: 'integer' }, look: { type: 'string', enum: Object.keys(LOOKS) }, reason: str() })) }),
      }));
      picked = Object.fromEntries(out.looks.map((x) => [x.lead_id, x]));
    } catch { /* the usual look for the kind of business is used instead */ }
  }
  for (const l of todo) {
    const p = picked[l.id] && LOOKS[picked[l.id].look] ? picked[l.id] : { look: defaultLook(l), reason: `the usual look for a ${String(l.category || 'business').replace(/_/g, ' ')}` };
    addOutput({ task_id: task.task_id, agent: 'Liva', kind: 'look', title: `Look for ${l.name}: ${p.look}`, body: JSON.stringify(p), lead_id: l.id, client_slug: prospectSlug(l), status: 'approved' });
  }
  const next = nextStage(task, 'Arturs');
  return { summary: `Chose the look for ${todo.length} demo website(s). ${next ? `Arturs builds them now (${next.task_id}).` : ''}`, outputLink: link(task) };
}

// Janis -----------------------------------------------------------------------

export async function writeFollowups(task) {
  const todo = leadsOf(task).filter((l) => l.email && !has(l.id, 'followup'));
  if (!todo.length) return { summary: 'No follow-up needed: these shops have no email address, or already have one.', outputLink: link(task) };
  let made = 0;
  const save = (lead, subject, body) => {
    addOutput({ task_id: task.task_id, agent: 'Janis', kind: 'followup', title: `Follow-up for ${lead.name} (send 3 days after the first email if they have not replied)`, platform: 'Email', body: `Subject: ${String(subject || `About the demo for ${lead.name}`).replace(/\s+/g, ' ').trim()}\n\n${finishText(body, demoUrl(lead))}`, lead_id: lead.id, client_slug: prospectSlug(lead), status: 'draft' });
    made++;
  };
  const errors = await inBatches(todo, 5, (l) => !has(l.id, 'followup'), async (batch) => {
    const out = await generateJson({
      system: `You are Janis, sales at OpenSign AI. Write a short, polite follow-up email (under 70 words) for a business that has not answered our first email about a free demo website. Remind them in one sentence, put the token DEMO_LINK once where the demo address goes, ask one yes or no question, then: Reply "no thanks" and we won't write again. Sign as ${bossName()}. No pressure, no emoji, never claim anything we don't know, never use square brackets. Language: ${outreachLanguage()}.`,
      prompt: batch.map((l) => `- lead_id ${l.id}: ${l.name} (${l.category}). What we noticed: ${l.need || 'no website listed'}`).join('\n'),
      schema: obj({ items: arr(obj({ lead_id: { type: 'integer' }, subject: str(), email: str() })) }),
    });
    for (const m of out.items) {
      const lead = batch.find((l) => l.id === m.lead_id) && getLead(m.lead_id);
      if (!lead || has(lead.id, 'followup') || !m.email || PLACEHOLDER.test(m.email.replace(/[[{]+\s*DEMO_LINK\s*[\]}]+/gi, ''))) continue;
      save(lead, m.subject, m.email);
    }
    // Asked one at a time and still nothing usable: a plain follow-up the Boss can edit.
    if (batch.length === 1 && !has(batch[0].id, 'followup') && outreachLanguage() === 'English') {
      const l = batch[0];
      save(l, `About the demo website for ${l.name}`, `Hello,\n\nA few days ago we sent you a free demo website we made for ${l.name}: DEMO_LINK\n\nWould you like us to change anything on it?\n\n${bossName()}`);
    }
  });
  const missing = leadsOf(task).filter((l) => l.email && !has(l.id, 'followup'));
  if (missing.length) throw new BlockedError(`Wrote ${made} of ${todo.length} follow-ups. Missing: ${missing.map((l) => l.name).join(', ')}. ${errors[0] || ''} Press Retry.`);
  return { summary: `Wrote ${made} follow-up email(s). Each can be sent 3 days after the first email if the shop has not replied.`, outputLink: link(task) };
}

// Rita ------------------------------------------------------------------------

const site = (leadId) => db.prepare("SELECT * FROM outputs WHERE lead_id = ? AND kind = 'site' AND status != 'rejected' ORDER BY id DESC LIMIT 1").get(leadId);
const pageOf = (o) => { try { return JSON.parse(o.body); } catch { return null; } };

/** The chatbot answers only from what the demo page says. */
export function knowledgeFor(page) {
  const facts = [
    { topic: 'Opening hours', answer: page.hours.join('; ') },
    { topic: 'Address', answer: page.address },
    ...(page.phone ? [{ topic: 'Phone', answer: page.phone }] : []),
    ...(page.email ? [{ topic: 'Email', answer: page.email }] : []),
    { topic: 'What we offer (examples on this demo)', answer: page.items.map((i) => i.name).join(', ') },
    { topic: 'About', answer: page.about },
  ];
  return {
    business_name: page.business_name,
    greeting: { lv: 'Sveiki! Kā varu palīdzēt?', ru: 'Здравствуйте! Чем могу помочь?' }[page.lang] || 'Hello! How can I help?',
    languages: ['English', 'Latvian', 'Russian'],
    demo: Boolean(page.demo),
    facts,
    booking_instructions: page.demo ? 'This page is a demo: say that a booking made here is not sent to the business, and give the phone number instead.' : 'Take the name, contact, date and time.',
    escalation_contact: page.phone || page.email || page.address,
    open_questions: [],
  };
}

export async function addChatbots(task) {
  const todo = leadsOf(task).filter((l) => site(l.id) && !has(l.id, 'chatbot'));
  let added = 0;
  let test = '';
  for (const l of todo) {
    const s = site(l.id);
    const page = pageOf(s);
    const m = /^\/sites\/([a-z0-9-]+)\//.exec(s.path || '');
    if (!page?.items || !m) continue;
    writeFile(join(SITES_DIR, m[1]), 'chatbot.json', JSON.stringify(knowledgeFor(page), null, 2));
    // The page draws the chat button when the knowledge file is there; draw it again now.
    const { renderSite } = await import('./arturs.js');
    const file = s.path.split('/').pop() || 'index.html';
    writeFile(join(SITES_DIR, m[1]), file, renderSite(m[1], page, {}, { chatbot: true }));
    addOutput({ task_id: task.task_id, agent: 'Rita', kind: 'chatbot', title: `Chatbot for ${l.name}`, body: `Answers from ${page.hours.length ? 'the opening hours, ' : ''}the address, contacts and offer on the demo page.`, path: s.path, lead_id: l.id, client_slug: m[1], status: 'approved' });
    added++;
    if (!test && aiAvailable()) {
      try { test = `Test on ${l.name}: "What are your opening hours?" got: ${(await answerVisitor(m[1], [], 'What are your opening hours?')).reply.slice(0, 200)}`; } catch (err) { test = `The test question failed: ${err.message}`; }
    }
  }
  return { summary: `Added a chatbot to ${added} demo website(s). It answers only from the page. ${test}`.trim(), outputLink: link(task) };
}

// Oskars ----------------------------------------------------------------------

/** What is wrong with one demo and its messages, as a list (empty when all is well). */
export function checkDemo(lead, s) {
  const problems = [];
  const page = pageOf(s);
  const file = join(SITES_DIR, s.client_slug, s.path.split('/').pop() || 'index.html');
  const html = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (!html) problems.push('the page file is missing');
  if (html && !/name="viewport"/.test(html)) problems.push('not set up for phones');
  if (/\[[^\]<>]{2,60}\]/.test(html.replace(/<script[\s\S]*?<\/script>/g, ''))) problems.push('it still has text in [brackets]');
  if (page?.demo && !/not the official website|nav oficiālā|не официальный/.test(html)) problems.push('the demo notice is missing');
  if (lead.phone && !html.includes('tel:')) problems.push('the phone number is not on the page');
  if (!page?.hours_spec) problems.push('no opening hours from the map: ask the owner');
  if (!page?.items?.length) problems.push('no products or services');
  const url = demoUrl(lead);
  for (const kind of ['outreach', 'message', 'followup']) {
    const o = db.prepare("SELECT body FROM outputs WHERE lead_id = ? AND kind = ? AND status != 'rejected' ORDER BY id DESC LIMIT 1").get(lead.id, kind);
    if (o && !o.body.includes(url)) problems.push(`the ${kind === 'outreach' ? 'email' : kind} does not link to this demo`);
  }
  return problems;
}

export async function checkDemos(task) {
  const todo = leadsOf(task).filter((l) => site(l.id));
  let ok = 0;
  for (const l of todo) {
    const problems = checkDemo(l, site(l.id));
    if (!problems.length) ok++;
    addOutput({ task_id: task.task_id, agent: 'Oskars', kind: 'qa', title: problems.length ? `Problems: ${l.name}` : `OK: ${l.name}`, body: problems.length ? `Check before approving: ${problems.join('; ')}.` : 'Page, phone link, demo notice, opening hours and message links are fine.', lead_id: l.id, client_slug: prospectSlug(l), status: 'approved' });
  }
  return { summary: `Checked ${todo.length} demo website(s) and their messages: ${ok} fine, ${todo.length - ok} with something to look at.`, outputLink: link(task) };
}
