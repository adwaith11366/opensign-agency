// Elina, Outreach and Content Writer.
// Two kinds of work: first-contact messages for new leads, and posts for the agency's own social pages.
// Everything she writes is a draft until the Boss approves it.

import { arr, generateJson, obj, str } from '../ai/index.js';
import { db } from '../db/index.js';
import { addOutput, updateLead } from '../db/records.js';
import { BlockedError } from '../workflow/errors.js';
import { isWritingBatch, writeForLeads } from './prospects.js';
import { redoOf, reviseMessage } from './revise.js';
import { AGENCY_CONTEXT, bossName, bossTone, numberIn, outreachLanguage, requireAi } from './common.js';

const POST_WORDS = /\bposts?\b|linkedin|caption|social media|instagram post|facebook post|newsletter|blog/i;

async function writePosts(task) {
  const text = `${task.title}\n${task.description || ''}`;
  const count = numberIn(text, 3, 10);
  const platform = /linkedin/i.test(text) ? 'LinkedIn' : /instagram/i.test(text) ? 'Instagram' : /facebook/i.test(text) ? 'Facebook' : null;
  const tone = bossTone();
  const out = await generateJson({
    system: `You are Elina, content writer at OpenSign AI.\n${AGENCY_CONTEXT}\nWrite in plain, friendly language. No hashtag walls (at most 3 hashtags). No emoji unless asked. Never invent client names, results or numbers.${tone ? `\nMatch the founder's tone, shown in this sample:\n${tone}` : ''}`,
    prompt: `Task: ${text}\nWrite exactly ${count} post(s)${platform ? ` for ${platform}` : ''}. Language: ${outreachLanguage()}.`,
    schema: obj({
      posts: arr(obj({ platform: { type: 'string', enum: ['LinkedIn', 'Instagram', 'Facebook'] }, title: str('Short internal title'), body: str() })),
    }),
  });
  const saved = out.posts.slice(0, count).map((p) =>
    addOutput({ task_id: task.task_id, agent: 'Elina', kind: 'post', title: p.title, platform: p.platform, body: p.body, status: 'draft' }),
  );
  const platforms = [...new Set(saved.map((s) => s.platform))].join(', ');
  return {
    summary: `Wrote ${saved.length} post draft(s) for ${platforms}. They wait for Boss approval in Approvals.`,
    outputLink: `/app#approvals?task=${task.task_id}`,
  };
}

function channelFor(lead) {
  if (lead.email) return 'Email';
  if (lead.instagram) return 'Instagram DM';
  if (lead.facebook) return 'Facebook message';
  return null;
}

async function writeOutreach(task) {
  const text = `${task.title}\n${task.description || ''}`;
  const count = numberIn(text, 10, 25);
  const leads = db
    .prepare(
      `SELECT * FROM leads WHERE status = 'New' AND (email IS NOT NULL OR instagram IS NOT NULL OR facebook IS NOT NULL)
       ORDER BY CASE WHEN email IS NOT NULL THEN 0 ELSE 1 END, id LIMIT ?`,
    )
    .all(count);
  if (!leads.length) {
    throw new BlockedError('No new leads with an email or social page to write to. Ask Andris for a lead search first.');
  }
  const tone = bossTone();
  const leadList = leads
    .map((l) => `- lead_id ${l.id}: ${l.name} (${l.category}, ${l.address || 'Riga'}); channel: ${channelFor(l)}; need: ${l.missing}`)
    .join('\n');

  const out = await generateJson({
    system: `You are Elina, outreach writer at OpenSign AI.\n${AGENCY_CONTEXT}\nRules for every message:
- Short (under 120 words), personal, specific to the business; no hard sell.
- Say plainly where we found them (their listing on OpenStreetMap / public maps).
- Use only the need given for that business. "No website found" or "Only a social page": say we couldn't find a website listed; never state that they have none. "Website does not open": say we had trouble opening it. "Website needs work" or "No online booking found": mention the one finding kindly, as something we noticed. Never criticise their business.
- Offer one concrete thing: a free demo landing page with a booking form.
- Ask one easy question they can answer with yes or no.
- End with a one-line opt-out ("Reply 'no thanks' and we won't write again").
- Sign as: ${bossName()}.
- Never claim things we don't know (reviews, revenue, their customers).${tone ? `\nMatch the founder's tone, shown in this sample:\n${tone}` : ''}`,
    prompt: `Write one first-contact message for each lead below. Language: ${outreachLanguage()}. For Email include a subject; for DMs leave subject empty.\n${leadList}`,
    schema: obj({
      messages: arr(obj({ lead_id: { type: 'integer' }, subject: str(), body: str() })),
    }),
  });

  let saved = 0;
  for (const m of out.messages) {
    const lead = leads.find((l) => l.id === m.lead_id);
    if (!lead) continue;
    addOutput({
      task_id: task.task_id,
      agent: 'Elina',
      kind: 'outreach',
      title: m.subject ? `${lead.name}: ${m.subject}` : `${lead.name}: first message`,
      platform: channelFor(lead),
      body: m.subject ? `Subject: ${m.subject}\n\n${m.body}` : m.body,
      lead_id: lead.id,
      status: 'draft',
    });
    updateLead(lead.id, { status: 'Draft ready' });
    saved++;
  }
  return {
    summary: `Drafted ${saved} first-contact message(s). They wait for Boss approval in Approvals.`,
    outputLink: `/app#approvals?task=${task.task_id}`,
  };
}

export async function runElina(task) {
  requireAi('Elina');
  const original = redoOf(task);
  if (original) return reviseMessage(task, original, 'Elina');
  if (isWritingBatch(task)) return writeForLeads(task);
  const text = `${task.title}\n${task.description || ''}`;
  return POST_WORDS.test(text) ? writePosts(task) : writeOutreach(task);
}
