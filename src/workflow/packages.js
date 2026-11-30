// A package = everything prepared for one found business: an email, a short message and a demo website.
// Andris's search starts it; Elina writes, Arturs builds; the Boss approves.

import { db } from '../db/index.js';
import { getLead, updateLead } from '../db/records.js';
import { slugify } from '../employees/common.js';
import { createTask, listTasks } from './tasks.js';
import { addLeads } from './projects.js';

export const PROSPECT = 'Prospect demo';
export const MAX_PACKAGES = 100;

export const baseUrl = () => (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
export const prospectSlug = (lead) => `${slugify(lead.name).slice(0, 45).replace(/-+$/, '')}-${lead.id}`;
/** The site this lead's demo lives at: one already built for it, or the address a new one will get. */
export const siteSlugFor = (lead) => db.prepare("SELECT client_slug FROM outputs WHERE lead_id = ? AND kind = 'site' ORDER BY id DESC LIMIT 1").get(lead.id)?.client_slug || prospectSlug(lead);
export const demoUrl = (lead) => `${baseUrl()}/sites/${siteSlugFor(lead)}/`;

export function leadsOf(task) {
  const ids = /LEADS: ([\d, ]+)/.exec(task.description || '')?.[1].split(',').map(Number) ?? [];
  return ids.map((id) => getLead(id)).filter((l) => l && !['Do not contact', 'Dismissed', 'Not interested'].includes(l.status));
}

const has = (leadId, kind) => Boolean(db.prepare("SELECT 1 FROM outputs WHERE lead_id = ? AND kind = ? AND status != 'rejected' LIMIT 1").get(leadId, kind));
export const needsWriting = (lead) => !has(lead.id, 'outreach') && !has(lead.id, 'message');
export const needsSite = (lead) => !has(lead.id, 'site');

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const describe = (list) => `${list.map((l) => l.name).join(', ').slice(0, 300)}\nLEADS: ${list.map((l) => l.id).join(', ')}`;

/**
 * Hand a group of shops to the team, all at once: Liva (looks, then Arturs builds, then Rita and Oskars),
 * Elina (email and message) and Janis (follow-up email). Shops that already have everything are skipped.
 */
export function startPackages(leads, { parentTask = null, assignedBy = 'Andris', projectId = parentTask?.project_id ?? null } = {}) {
  const list = leads.filter((l) => needsWriting(l) || needsSite(l)).slice(0, MAX_PACKAGES);
  if (!list.length) return [];
  addLeads(projectId, list);
  for (const l of list) if (l.status === 'New') updateLead(l.id, { status: 'Preparing' });
  const common = { priority: 'High', assignedBy, parentTaskId: parentTask?.task_id, projectId, description: describe(list) };
  const tasks = [
    createTask({ ...common, agent: 'Liva', title: `Choose the look for ${plural(list.length, 'demo website', 'demo websites')}` }),
    createTask({ ...common, agent: 'Elina', title: `Prepare emails and messages for ${plural(list.length, 'business', 'businesses')}` }),
  ];
  const withEmail = list.filter((l) => l.email);
  if (withEmail.length) tasks.push(createTask({ ...common, description: describe(withEmail), agent: 'Janis', title: `Write follow-up emails for ${plural(withEmail.length, 'business', 'businesses')}` }));
  return tasks;
}

const STAGE = {
  Arturs: (n) => `Build demo websites for ${plural(n, 'business', 'businesses')}`,
  Rita: (n) => `Add chatbots to ${plural(n, 'demo website', 'demo websites')}`,
  Oskars: (n) => `Check demo websites for ${plural(n, 'business', 'businesses')}`,
};

/** The next step for the same shops, given once even when a task is run again. */
export function nextStage(task, agent) {
  const before = listTasks({ parent: task.task_id }).find((t) => t.agent === agent);
  if (before) return before;
  const list = leadsOf(task);
  if (!list.length) return null;
  return createTask({ agent, title: STAGE[agent](list.length), description: describe(list), priority: 'High', assignedBy: task.agent, parentTaskId: task.task_id, projectId: task.project_id ?? null });
}

/** Everything prepared for the leads a search found (or for chosen leads), for the search report. */
export function packageReport({ taskId, leadIds, projectId }) {
  const leads = projectId ? db.prepare('SELECT l.* FROM project_leads p JOIN leads l ON l.id = p.lead_id WHERE p.project_id = ? ORDER BY p.added_at, l.id').all(projectId) : taskId ? db.prepare('SELECT * FROM leads WHERE found_by_task = ? ORDER BY id').all(taskId) : leadIds.map((id) => getLead(id)).filter(Boolean);
  return leads.map((l) => {
    const latest = (kind) => db.prepare("SELECT * FROM outputs WHERE lead_id = ? AND kind = ? AND status != 'rejected' ORDER BY id DESC LIMIT 1").get(l.id, kind) ?? null;
    return { lead: l, email: latest('outreach'), message: latest('message'), site: latest('site'), followup: latest('followup'), qa: latest('qa'), look: latest('look'), chatbot: latest('chatbot') };
  });
}
