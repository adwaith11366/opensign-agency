// The Boss's approval gates. Approving an output moves the client to the next stage.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../db/index.js';
import { SITES_DIR, writeFile } from '../employees/common.js';
import { addOutput, getLead, getOutput, setOutputStatus, updateLead } from '../db/records.js';
import { PROSPECT } from './packages.js';
import { createTask } from './tasks.js';

export class ApprovalError extends Error {}

const NEXT_STAGE = {
  brand_kit: (o) => ({
    agent: 'Arturs',
    title: `Build demo site for ${o.title.replace(/^Brand kit: /, '')}`,
    description: `Build the landing page with booking form using the approved brand kit (output #${o.id}).`,
  }),
  // A demo for a business that hasn't answered yet gets no chatbot; a client's own site does.
  site: (o) => o.platform === PROSPECT ? null : ({
    agent: 'Rita',
    title: `Chatbot for ${o.client_slug}`,
    description: `Set up the customer chatbot on the approved demo site ${o.path}.`,
  }),
};

/** Put an approved draft page live at /sites/<slug>/. */
function publishSite(o) {
  const m = /^\/sites\/([a-z0-9-]+)\/(draft-[a-z0-9-]+\.html)$/.exec(o.path || '');
  if (!m) return;
  const dir = join(SITES_DIR, m[1]);
  if (!existsSync(join(dir, m[2]))) throw new ApprovalError('The draft page is missing. Run the build again.');
  writeFile(dir, 'index.html', readFileSync(join(dir, m[2]), 'utf8'));
  db.prepare('UPDATE outputs SET path = ? WHERE id = ?').run(`/sites/${m[1]}/`, o.id);
  o.path = `/sites/${m[1]}/`;
}

/** Once the site and its chatbot are approved, prepare the email that shows the client the demo. */
function draftDemoMessage(o) {
  const lead = getLead(db.prepare("SELECT lead_id FROM outputs WHERE client_slug = ? AND lead_id IS NOT NULL ORDER BY id DESC LIMIT 1").get(o.client_slug)?.lead_id);
  if (!lead) return;
  const base = (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
  addOutput({
    task_id: o.task_id,
    agent: 'Janis',
    kind: 'demo_message',
    title: `Demo for ${lead.name}`,
    platform: 'Email',
    body: `Subject: Your demo page for ${lead.name}\n\nHello,\n\nThe demo page we talked about is ready:\n${base}/sites/${o.client_slug}/\n\nYou can try the booking form and ask the chat assistant a question. Anything still marked for you to confirm is a detail we need from you.\n\nPlease reply with what you would like to change, or tell us if you are happy with it. If you would rather not hear from us again, reply "no thanks".\n\nOpenSign AI`,
    lead_id: lead.id,
    client_slug: o.client_slug,
    status: 'draft',
  });
}

/**
 * @param {number} id output id
 * @param {'approve'|'reject'|'mark_sent'|'mark_published'} action
 * @param {string} [comment] Boss's note (required for reject)
 */
export function decide(id, action, comment) {
  const o = getOutput(id);
  if (!o) throw new ApprovalError(`Output ${id} not found.`);

  if (action === 'reject') {
    if (!comment) throw new ApprovalError('Say what to change when you send something back.');
    const updated = setOutputStatus(id, 'rejected', comment);
    // The same employee redoes it, with the Boss's comment.
    const redo = o.task_id
      ? createTask({
          agent: o.agent,
          title: `Redo: ${o.title}`,
          description: `The Boss sent this back: "${comment}". Original output #${o.id}.`,
          priority: 'High',
          assignedBy: 'Boss',
          parentTaskId: o.task_id,
          leadId: o.lead_id,
        })
      : null;
    return { output: updated, created: redo };
  }

  if (action === 'approve') {
    if (o.status !== 'draft' && o.status !== 'rejected') throw new ApprovalError(`Output ${id} is already ${o.status}.`);
    if (o.kind === 'site') publishSite(o);
    setOutputStatus(id, 'approved', comment);
    const updated = getOutput(id);
    if (o.kind === 'chatbot') draftDemoMessage(o);
    if (o.kind === 'outreach' && o.lead_id && ['New', 'Preparing', 'Draft ready'].includes(getLead(o.lead_id)?.status)) updateLead(o.lead_id, { status: 'Approved to send' });
    const next = NEXT_STAGE[o.kind]?.(o);
    const created = next ? createTask({ ...next, priority: 'High', assignedBy: 'Boss', parentTaskId: o.task_id }) : null;
    return { output: updated, created };
  }

  if (action === 'mark_sent') {
    if (o.status !== 'approved') throw new ApprovalError('Only approved messages can be marked as sent.');
    const updated = setOutputStatus(id, 'sent', comment);
    if (o.lead_id) updateLead(o.lead_id, { status: 'Contacted' });
    return { output: updated, created: null };
  }

  if (action === 'mark_published') {
    if (o.status !== 'approved') throw new ApprovalError('Only approved posts can be marked as published.');
    return { output: setOutputStatus(id, 'published', comment), created: null };
  }

  throw new ApprovalError(`Unknown action ${action}.`);
}
