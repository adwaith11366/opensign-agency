// Janis, Sales and Intake: reads a client's reply (pasted into the task), sorts it, drafts the answer,
// and for a "yes" writes the requirements brief and hands it to Liva.

import { arr, generateJson, obj, str } from '../ai/index.js';
import { db } from '../db/index.js';
import { addOutput, updateLead } from '../db/records.js';
import { createTask } from '../workflow/tasks.js';
import { BlockedError } from '../workflow/errors.js';
import { AGENCY_CONTEXT, bossName, outreachLanguage, requireAi, slugify } from './common.js';

const LEAD_STATUS = { yes: 'Interested', no: 'Not interested', later: 'Follow up later', question: 'Replied' };

export async function runJanis(task) {
  requireAi('Janis');
  const text = `${task.title}\n${task.description || ''}`;
  if ((task.description || '').trim().length < 15) {
    throw new BlockedError("Paste the client's reply (and who sent it) into the task description, then press Retry.");
  }

  const leads = db.prepare("SELECT id, name FROM leads WHERE status != 'New' ORDER BY id DESC LIMIT 200").all();
  const out = await generateJson({
    system: `You are Janis, sales and intake at OpenSign Studio.\n${AGENCY_CONTEXT}\nYou read replies from business owners. Be accurate: only record requirements the owner actually stated; put everything else in missing_info.`,
    prompt: `Here is a reply from a business owner (and any notes from the Boss):\n"""${text}"""\n\nKnown leads we contacted (id: name): ${leads.map((l) => `${l.id}: ${l.name}`).join('; ') || 'none'}\n\nClassify the intent, draft our answer (language: ${outreachLanguage()}, signed "${bossName()}"), and extract the requirements. If the reply is a yes, the answer should thank them and ask for the missing information.`,
    schema: obj({
      business_name: str('Name of the business, or empty if unknown'),
      lead_id: { type: 'integer', description: 'Matching lead id, or 0 if none matches' },
      intent: { type: 'string', enum: ['yes', 'no', 'later', 'question'] },
      summary: str('One sentence on what the owner said'),
      reply_subject: str(),
      reply_body: str(),
      requirements: obj({
        business_type: str(),
        wants: arr(str()),
        pages: arr(str()),
        booking: str('What kind of booking they need, or empty'),
        languages: arr(str()),
        content_available: str('Photos, menu, logo they said they have'),
        budget: str(),
        deadline: str(),
        notes: str(),
      }),
      missing_info: arr(str()),
    }),
  });

  // Only trust the model's lead match if that lead's name really appears in the reply.
  const norm = (s) => slugify(s).replace(/-/g, ' ');
  const proposed = out.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(out.lead_id) : null;
  const lead = proposed && norm(text).includes(norm(proposed.name)) ? proposed : null;
  const business = out.business_name || lead?.name || 'Unknown business';
  const slug = slugify(business);
  if (lead) updateLead(lead.id, { status: LEAD_STATUS[out.intent], notes: out.summary });

  // Small models sometimes echo the client's message instead of answering it; write the answer separately then.
  const echoed = (out.reply_body || '').length < 40 || norm(text).includes(norm(out.reply_body).slice(0, 80));
  if (echoed) {
    const again = await generateJson({
      system: `You are Janis at OpenSign Studio. Write OUR answer to a business owner's message. Do not repeat their message. Thank them, confirm what they asked for in one sentence, ask for: ${out.missing_info.slice(0, 3).join('; ') || 'anything still unclear'}, and propose a short call. Under 120 words. Language: ${outreachLanguage()}. Sign as "${bossName()}".`,
      prompt: `Their message:\n"""${text}"""`,
      schema: obj({ subject: str(), body: str() }),
    });
    out.reply_subject = again.subject;
    out.reply_body = again.body;
  }

  addOutput({
    task_id: task.task_id,
    agent: 'Janis',
    kind: 'reply',
    title: `Reply to ${business}: ${out.reply_subject || out.intent}`,
    platform: 'Email',
    body: `Subject: ${out.reply_subject}\n\n${out.reply_body}`,
    lead_id: lead?.id ?? null,
    client_slug: slug,
    status: 'draft',
  });

  if (out.intent !== 'yes') {
    return {
      summary: `${business}: ${out.intent}. ${out.summary} Reply drafted for approval.`,
      outputLink: `/app#approvals?task=${task.task_id}`,
    };
  }

  const brief = { business, ...out.requirements, missing_info: out.missing_info };
  addOutput({
    task_id: task.task_id,
    agent: 'Janis',
    kind: 'brief',
    title: `Requirements brief: ${business}`,
    body: JSON.stringify(brief, null, 2),
    lead_id: lead?.id ?? null,
    client_slug: slug,
    status: 'approved',
  });

  const next = createTask({
    title: `Brand kit for ${business}`,
    description: `Make the brand kit for ${business} from the requirements brief written in ${task.task_id}.`,
    agent: 'Liva',
    priority: task.priority,
    assignedBy: 'Janis',
    parentTaskId: task.task_id,
  });
  const gaps = out.missing_info.length ? ` Still missing: ${out.missing_info.join(', ')}.` : '';
  return {
    summary: `${business} said yes. Brief written and ${next.task_id} handed to Liva.${gaps} Reply drafted for approval.`,
    outputLink: `/app#approvals?task=${task.task_id}`,
  };
}
