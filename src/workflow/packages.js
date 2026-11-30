// A package = everything prepared for one found business: an email, a short message and a demo website.
// Andris's search starts it; Elina writes, Arturs builds; the Boss approves.

import { db } from '../db/index.js';
import { getLead, updateLead } from '../db/records.js';
import { slugify } from '../employees/common.js';
import { createTask } from './tasks.js';

export const PROSPECT = 'Prospect demo';
export const MAX_PACKAGES = 25;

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

/** Queue the writing and the building for these leads. Leads that already have both are skipped. */
export function startPackages(leads, { parentTask = null, assignedBy = 'Andris' } = {}) {
  const list = leads.filter((l) => needsWriting(l) || needsSite(l)).slice(0, MAX_PACKAGES);
  if (!list.length) return [];
  const ids = `LEADS: ${list.map((l) => l.id).join(', ')}`;
  const names = list.map((l) => l.name).join(', ').slice(0, 300);
  for (const l of list) if (l.status === 'New') updateLead(l.id, { status: 'Preparing' });
  const common = { priority: 'High', assignedBy, parentTaskId: parentTask?.task_id };
  return [
    createTask({ ...common, agent: 'Arturs', title: `Build demo websites for ${list.length} business${list.length === 1 ? '' : 'es'}`, description: `${names}\n${ids}` }),
    createTask({ ...common, agent: 'Elina', title: `Prepare emails and messages for ${list.length} business${list.length === 1 ? '' : 'es'}`, description: `${names}\n${ids}` }),
  ];
}

/** Everything prepared for the leads a search found (or for chosen leads), for the search report. */
export function packageReport({ taskId, leadIds }) {
  const leads = taskId ? db.prepare('SELECT * FROM leads WHERE found_by_task = ? ORDER BY id').all(taskId) : leadIds.map((id) => getLead(id)).filter(Boolean);
  return leads.map((l) => {
    const latest = (kind) => db.prepare("SELECT * FROM outputs WHERE lead_id = ? AND kind = ? AND status != 'rejected' ORDER BY id DESC LIMIT 1").get(l.id, kind) ?? null;
    return { lead: l, email: latest('outreach'), message: latest('message'), site: latest('site') };
  });
}
