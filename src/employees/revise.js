// A message or post the Boss sent back: rewrite that same one, for the same business.
import { generateJson, obj, str } from '../ai/index.js';
import { addOutput, getLead, getOutput } from '../db/records.js';

const KINDS = ['outreach', 'message', 'followup', 'post', 'reply', 'demo_message', 'finished_message'];

/** The output this redo task is about, or null when it isn't a message redo. */
export function redoOf(task) {
  const id = /^Redo: /.test(task.title) && /Original output #(\d+)/.exec(task.description || '')?.[1];
  const o = id ? getOutput(Number(id)) : null;
  return o && KINDS.includes(o.kind) ? o : null;
}

export async function reviseMessage(task, original, author) {
  const lead = original.lead_id ? getLead(original.lead_id) : null;
  const out = await generateJson({
    system: `You are ${author} at OpenSign AI. Rewrite one text exactly as the Boss asks and change nothing else. Keep any web address, opt-out line and "Subject:" line. The company is called OpenSign AI. Never invent facts. Never say a business has no website; say we couldn't find one listed.`,
    prompt: `${lead ? `Business: ${lead.name}\n` : ''}The Boss's comment:\n"""${original.boss_comment || task.description}"""\n\nThe text:\n"""${original.body}"""`,
    schema: obj({ text: str('The whole rewritten text') }),
  });
  addOutput({ task_id: task.task_id, agent: original.agent, kind: original.kind, title: original.title, platform: original.platform, body: out.text.trim(), lead_id: original.lead_id, client_slug: original.client_slug, status: 'draft' });
  return { summary: `Rewrote "${original.title}" as you asked. It waits for approval.`, outputLink: `/app#approvals?task=${task.task_id}` };
}
