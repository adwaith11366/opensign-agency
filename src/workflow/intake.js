// Every task the Boss gives goes through here first. Work about businesses always runs the whole workflow
// (find -> email + message + demo website -> Boss approves -> send), whoever it was given to.

import { aiAvailable } from '../ai/index.js';
import { db } from '../db/index.js';
import { namesBusinessKind } from '../employees/andris.js';
import { needsSite, needsWriting, startPackages } from './packages.js';
import { createTask, listTasks } from './tasks.js';

const OTHER_WORK = /\bposts?\b|linkedin|caption|newsletter|blog|audit|chat ?bot|brand kit|\blogos?\b|daily brief|repl(y|ied)|client said|check leads|re-?check|^redo\b|^change the/i;
const SEARCH = /\b(find|search|scout|look for|get me|list)\b/i;
const MAKE = /\b(make|build|create|write|draft|prepare|send|e-?mails?|message|contact|website|websites|web ?apps?|demos?|landing)\b/i;

/** Does this text ask for new businesses (and whatever comes after finding them)? */
export function asksForBusinesses(text) {
  if (OTHER_WORK.test(text)) return false;
  const kind = namesBusinessKind(text) || /\b(business(es)?|companies|shops?|leads|clients|customers)\b/i.test(text);
  return Boolean(kind && (SEARCH.test(text) || (MAKE.test(text) && /\b\d{1,3}\b/.test(text))));
}

/** Businesses from our list that the text names. */
export function namedLeads(text) {
  const t = ` ${text.toLowerCase()} `;
  return db.prepare("SELECT * FROM leads WHERE status NOT IN ('Do not contact','Dismissed','Not interested')").all().filter((l) => {
    const n = l.name.toLowerCase();
    const i = n.length > 3 ? t.indexOf(n) : -1;
    return i > 0 && !/[\p{L}\p{N}]/u.test(t[i - 1]) && !/[\p{L}\p{N}]/u.test(t[i + n.length]);
  });
}

const open = (tasks) => tasks.map((t) => `${t.task_id} to ${t.agent}`).join(', ');

/** Returns a finished result when the workflow takes the task over, or null to let the employee do it. */
export function takeIntoWorkflow(task) {
  if (!/^Boss/.test(task.assigned_by) || task.parent_task_id || !aiAvailable()) return null;
  if (!['Mara', 'Elina', 'Arturs', 'Janis', 'Andris'].includes(task.agent)) return null;
  const text = `${task.title}\n${task.description || ''}`;
  if (OTHER_WORK.test(text)) return null;
  const done = listTasks({ parent: task.task_id });

  // A business already in the list: prepare what it is missing.
  if (task.agent !== 'Janis' && MAKE.test(text) && !/\b\d{1,3}\b/.test(task.title)) {
    const todo = namedLeads(text).filter((l) => needsWriting(l) || needsSite(l));
    if (todo.length) {
      const tasks = startPackages(todo, { parentTask: task, assignedBy: task.agent });
      return { summary: `Preparing the email, message and demo website for ${todo.map((l) => l.name).join(', ')}: ${open(tasks)}.`, outputLink: `/app#package?leads=${todo.map((l) => l.id).join(',')}` };
    }
  }
  if (task.agent === 'Andris') return null; // his own search starts the rest

  // Leads found earlier and not written to yet.
  if (/\b(new|existing|our|the|these|all) leads\b/i.test(text) && MAKE.test(text) && !SEARCH.test(text)) {
    const n = Math.min(25, Number(/\b(\d{1,3})\b/.exec(text)?.[1]) || 10);
    const leads = db.prepare("SELECT * FROM leads WHERE status = 'New' ORDER BY email IS NULL, id LIMIT ?").all(n);
    if (!leads.length) return null;
    const tasks = startPackages(leads, { parentTask: task, assignedBy: task.agent });
    if (tasks.length) return { summary: `Preparing the email, message and demo website for ${leads.length} lead(s): ${open(tasks)}.`, outputLink: `/app#package?leads=${leads.map((l) => l.id).join(',')}` };
  }

  if (!asksForBusinesses(text)) return null;
  const search = done.find((t) => t.agent === 'Andris')
    ?? createTask({ agent: 'Andris', title: task.title, description: task.description, priority: task.priority, deadline: task.deadline, assignedBy: task.agent, parentTaskId: task.task_id });
  return { summary: `Started the workflow: Andris finds the businesses (${search.task_id}), then Elina writes the emails and messages and Arturs builds the demo websites.`, outputLink: `/app#package?task=${search.task_id}` };
}
