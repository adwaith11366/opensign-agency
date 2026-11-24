// The Boss's approval gates. Approving an output moves the client to the next stage.

import { getOutput, setOutputStatus, updateLead } from '../db/records.js';
import { createTask } from './tasks.js';

export class ApprovalError extends Error {}

const NEXT_STAGE = {
  brand_kit: (o) => ({
    agent: 'Arturs',
    title: `Build demo site for ${o.title.replace(/^Brand kit: /, '')}`,
    description: `Build the landing page with booking form using the approved brand kit (output #${o.id}).`,
  }),
  site: (o) => ({
    agent: 'Rita',
    title: `Chatbot for ${o.client_slug}`,
    description: `Set up the customer chatbot on the approved demo site ${o.path}.`,
  }),
};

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
        })
      : null;
    return { output: updated, created: redo };
  }

  if (action === 'approve') {
    if (o.status !== 'draft' && o.status !== 'rejected') throw new ApprovalError(`Output ${id} is already ${o.status}.`);
    const updated = setOutputStatus(id, 'approved', comment);
    if (o.kind === 'outreach' && o.lead_id) updateLead(o.lead_id, { status: 'Approved to send' });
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
