// Projects: one per request from the Boss ("find me 50 shops"). Mara keeps each one up to date: the shops,
// their details and contacts, what every employee has done for each, and a dated log of updates.

import { db, nowIso } from '../db/index.js';
import { getLead } from '../db/records.js';

export const getProject = (id) => db.prepare('SELECT * FROM projects WHERE id = ?').get(id ?? null) ?? null;

export function createProject({ taskId = null, title, wanted = null }) {
  const now = nowIso();
  const id = Number(db.prepare('INSERT INTO projects(task_id, title, wanted, status, created_at, updated_at) VALUES(?,?,?,?,?,?)').run(taskId, String(title).slice(0, 300), wanted, 'Working', now, now).lastInsertRowid);
  if (taskId) db.prepare('UPDATE tasks SET project_id = ? WHERE task_id = ?').run(id, taskId);
  return getProject(id);
}

export function logProject(id, actor, note) {
  if (!id) return;
  const now = nowIso();
  db.prepare('INSERT INTO project_log(project_id, at, actor, note) VALUES(?,?,?,?)').run(id, now, actor, String(note).slice(0, 1000));
  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, id);
}

export function addLeads(id, leads) {
  if (!id) return;
  const ins = db.prepare('INSERT OR IGNORE INTO project_leads(project_id, lead_id, added_at) VALUES(?,?,?)');
  for (const l of leads) ins.run(id, l.id, nowIso());
}

const leadIds = (id) => db.prepare('SELECT lead_id FROM project_leads WHERE project_id = ? ORDER BY added_at, lead_id').all(id).map((r) => r.lead_id);
export const projectLeads = (id) => leadIds(id).map(getLead).filter(Boolean);

const latest = (leadId, kind) => db.prepare("SELECT * FROM outputs WHERE lead_id = ? AND kind = ? AND status != 'rejected' ORDER BY id DESC LIMIT 1").get(leadId, kind) ?? null;
const state = (o) => (!o ? '-' : { draft: 'Waiting for approval', approved: 'Approved', sent: 'Sent', published: 'Online', offline: 'Offline' }[o.status] || o.status);

/** One row per shop: details, contacts and every step. */
export function shopRows(id) {
  return projectLeads(id).map((l) => {
    const site = latest(l.id, 'site');
    const sent = db.prepare("SELECT s.* FROM sent_messages s JOIN outputs o ON o.id = s.output_id WHERE s.lead_id = ? AND o.kind = 'outreach' ORDER BY s.id DESC LIMIT 1").get(l.id);
    const replies = db.prepare('SELECT COUNT(*) n FROM received_messages WHERE lead_id = ? AND test = 0').get(l.id).n;
    const qa = latest(l.id, 'qa');
    return {
      lead: l,
      look: latest(l.id, 'look') ? JSON.parse(latest(l.id, 'look').body).look : '-',
      email: l.email ? state(latest(l.id, 'outreach')) : 'No email address',
      message: state(latest(l.id, 'message')),
      website: site ? (site.status === 'approved' ? 'Online' : state(site)) : '-',
      site_path: site?.path ?? null,
      chatbot: latest(l.id, 'chatbot') ? 'Added' : '-',
      checked: qa ? (/^OK/.test(qa.title) ? 'OK' : 'Problems found') : '-',
      checked_note: qa?.body ?? '',
      followup: l.email ? state(latest(l.id, 'followup')) : '-',
      sent: sent ? (sent.test ? 'Test sent to you' : `Sent ${sent.sent_at.slice(0, 10)}`) : '-',
      replies,
    };
  });
}

export function projectSummary(p) {
  const rows = shopRows(p.id);
  const count = (f) => rows.filter(f).length;
  const tasks = db.prepare('SELECT agent, status, COUNT(*) n FROM tasks WHERE project_id = ? GROUP BY agent, status').all(p.id);
  return {
    ...p,
    task: p.task_id ? db.prepare('SELECT task_id, agent, title, status FROM tasks WHERE task_id = ?').get(p.task_id) : null,
    found: rows.length,
    emails: count((r) => !['-', 'No email address'].includes(r.email)),
    messages: count((r) => r.message !== '-'),
    websites: count((r) => r.website !== '-'),
    chatbots: count((r) => r.chatbot !== '-'),
    checked: count((r) => r.checked !== '-'),
    followups: count((r) => !['-'].includes(r.followup)),
    sent: count((r) => r.sent.startsWith('Sent')),
    replies: count((r) => r.replies > 0),
    working: tasks.filter((t) => ['Queued', 'In Progress'].includes(t.status)).reduce((s, t) => s + t.n, 0),
    blocked: tasks.filter((t) => t.status === 'Blocked').reduce((s, t) => s + t.n, 0),
    team: [...new Set(tasks.map((t) => t.agent))],
  };
}

export const listProjects = () => db.prepare('SELECT * FROM projects ORDER BY id DESC').all().map(projectSummary);

export function projectDetail(id) {
  const p = getProject(id);
  if (!p) return null;
  return {
    project: projectSummary(p),
    shops: shopRows(id),
    log: db.prepare('SELECT * FROM project_log WHERE project_id = ? ORDER BY id DESC LIMIT 300').all(id),
    tasks: db.prepare('SELECT task_id, agent, title, status, blocked_reason, output_summary, updated_at FROM tasks WHERE project_id = ? ORDER BY id').all(id),
  };
}

/** After each task of a project: note it, and when nothing is left running, Mara writes where it stands. */
export function afterProjectTask(task, outcome, failed = false) {
  if (!task.project_id) return;
  logProject(task.project_id, task.agent, outcome);
  const open = db.prepare("SELECT COUNT(*) n FROM tasks WHERE project_id = ? AND status IN ('Queued','In Progress') AND task_id != ?").get(task.project_id, task.task_id).n;
  if (open) return;
  const s = projectSummary(getProject(task.project_id));
  const blocked = s.blocked + (failed ? 1 : 0);
  const status = blocked ? 'Ready, with problems' : 'Ready for you';
  db.prepare('UPDATE projects SET status = ? WHERE id = ?').run(status, task.project_id);
  logProject(task.project_id, 'Mara', `${status}. ${s.found}${s.wanted ? ` of ${s.wanted}` : ''} shops found; ${s.emails} emails, ${s.messages} messages, ${s.websites} demo websites, ${s.chatbots} chatbots and ${s.followups} follow-ups made; ${s.checked} websites checked.${blocked ? ` ${blocked} task(s) are blocked: open them to retry.` : ''} Everything waits for your approval.`);
}
