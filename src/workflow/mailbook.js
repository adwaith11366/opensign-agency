// Company mail: every email to send, sent and received, in one list (dashboard, brief and Google Sheet use it).

import { db } from '../db/index.js';
import { getLead, listOutputs } from '../db/records.js';
import { SENDABLE, parseMessage, recipientFor } from './mailbox.js';
import { leadsOf } from './packages.js';
import { listTasks } from './tasks.js';

const KIND = { outreach: 'First email', followup: 'Follow-up email', reply: 'Our reply', demo_message: 'Demo email', finished_message: 'Website finished' };

export function mailbook() {
  const real = new Map(db.prepare('SELECT * FROM sent_messages').all().map((s) => [s.output_id, s]));
  const out = [];
  for (const kind of SENDABLE) {
    for (const o of listOutputs({ kind, limit: 2000 })) {
      if (o.status === 'rejected' || (o.platform && o.platform !== 'Email')) continue;
      const lead = o.lead_id ? getLead(o.lead_id) : null;
      const s = real.get(o.id);
      const { to, why } = recipientFor(o);
      const { subject, text } = parseMessage(o, lead || { name: o.title });
      const sent = o.status === 'sent';
      out.push({
        id: `out-${o.id}`,
        output_id: o.id,
        box: sent ? 'sent' : 'to_send',
        kind: KIND[kind],
        business: lead?.name || '-',
        lead_id: lead?.id ?? null,
        from: 'OpenSign AI',
        to: sent ? (s && !s.test ? s.to_addr : lead?.email || '-') : to || lead?.email || '-',
        subject,
        body: text,
        raw: o.body,
        // "Sent by you" = the Boss pressed "I sent it"; the app did not send it.
        status: sent ? (s && !s.test ? 'Sent' : 'Sent by you') : o.status === 'approved' ? (s?.test ? 'Approved, test sent to you' : 'Approved, ready to send') : 'Waiting for approval',
        output_status: o.status,
        send_to: sent ? null : to,
        problem: sent ? null : why,
        at: sent ? s?.sent_at || o.published_at : o.created_at,
        task_id: o.task_id,
      });
    }
  }
  // Emails still being written: shops in a writing task that is waiting or running.
  const writing = [...listTasks({ status: 'Queued' }), ...listTasks({ status: 'In Progress' })].filter((t) => /^(Prepare emails and messages|Write follow-up emails) for/.test(t.title));
  for (const t of writing) {
    const kind = t.agent === 'Janis' ? 'followup' : 'outreach';
    for (const l of leadsOf(t).filter((x) => x.email)) {
      if (db.prepare("SELECT 1 FROM outputs WHERE lead_id = ? AND kind = ? AND status != 'rejected'").get(l.id, kind)) continue;
      out.push({ id: `wip-${t.task_id}-${l.id}`, box: 'to_send', kind: KIND[kind], business: l.name, lead_id: l.id, from: 'OpenSign AI', to: l.email, subject: '', body: '', status: `Being written by ${t.agent}`, output_status: 'writing', at: t.updated_at, task_id: t.task_id });
    }
  }
  for (const r of db.prepare('SELECT * FROM received_messages').all()) {
    const lead = getLead(r.lead_id);
    out.push({ id: `in-${r.message_id}`, box: 'received', kind: 'Reply from client', business: lead?.name || '-', lead_id: r.lead_id, from: r.from_addr, to: 'OpenSign AI', subject: '', body: r.body, status: r.test ? 'Received (test)' : 'Received', at: r.received_at, task_id: r.task_id });
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** Mail for the daily brief: the last 24 hours, and everything still to send. */
export function mailForBrief(now = new Date()) {
  const since = new Date(now.getTime() - 864e5).toISOString();
  const all = mailbook();
  const recent = (box) => all.filter((m) => m.box === box && m.at >= since);
  return { sent: recent('sent'), received: recent('received'), toSend: all.filter((m) => m.box === 'to_send') };
}
