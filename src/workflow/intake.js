// Every task the Boss gives goes through here first. Work about businesses always runs the whole workflow
// (find -> email + message + demo website -> Boss approves -> send), whoever it was given to.

import { aiAvailable } from '../ai/index.js';
import { db } from '../db/index.js';
import { namesBusinessKind } from '../employees/andris.js';
import { needsSite, needsWriting, startPackages } from './packages.js';
import { createTask, listTasks } from './tasks.js';
import { createProject, getProject, logProject } from './projects.js';

const OTHER_WORK = /\bposts?\b|linkedin|caption|newsletter|blog|audit|chat ?bot|brand kit|\blogos?\b|daily brief|repl(y|ied)|client said|\bcheck\b|\breview\b|re-?check|^redo\b|^change the/i;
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

/** The project for this request, opened by Mara the first time. */
function projectFor(task, note) {
  if (task.project_id && getProject(task.project_id)) return getProject(task.project_id);
  const wanted = Number(/\b(\d{1,3})\b/.exec(task.title)?.[1]) || null;
  const p = createProject({ taskId: task.task_id, title: task.title, wanted });
  task.project_id = p.id;
  logProject(p.id, 'Mara', note);
  return p;
}

const open = (tasks) => tasks.map((t) => `${t.task_id} to ${t.agent}`).join(', ');

/** Returns a finished result when the workflow takes the task over, or null to let the employee do it. */
export function takeIntoWorkflow(task) {
  if (!/^Boss/.test(task.assigned_by) || task.parent_task_id || !aiAvailable()) return null;
  if (!['Mara', 'Elina', 'Arturs', 'Janis', 'Andris', 'Liva', 'Rita', 'Oskars'].includes(task.agent)) return null;
  const text = `${task.title}\n${task.description || ''}`;
  if (OTHER_WORK.test(text)) return null;
  const done = listTasks({ parent: task.task_id });

  // A business already in the list: prepare what it is missing.
  if (task.agent !== 'Janis' && MAKE.test(text) && !/\b\d{1,3}\b/.test(task.title)) {
    const todo = namedLeads(text).filter((l) => needsWriting(l) || needsSite(l));
    if (todo.length) {
      const p = projectFor(task, `Opened this project for ${todo.map((l) => l.name).join(', ')}, already in our leads.`);
      const tasks = startPackages(todo, { parentTask: task, assignedBy: task.agent, projectId: p.id });
      logProject(p.id, 'Mara', `Gave the work to ${open(tasks)}.`);
      return { summary: `Preparing everything for ${todo.map((l) => l.name).join(', ')}: ${open(tasks)}.`, outputLink: `/app#project?id=${p.id}` };
    }
  }
  if (task.agent === 'Andris') return null; // his own search starts the rest

  // Leads found earlier and not written to yet.
  if (/\b(new|existing|our|the|these|all) leads\b/i.test(text) && MAKE.test(text) && !SEARCH.test(text)) {
    const n = Math.min(25, Number(/\b(\d{1,3})\b/.exec(text)?.[1]) || 10);
    const leads = db.prepare("SELECT * FROM leads WHERE status = 'New' ORDER BY email IS NULL, id LIMIT ?").all(n);
    if (!leads.length) return null;
    const p = projectFor(task, `Opened this project for ${leads.length} lead(s) we found earlier.`);
    const tasks = startPackages(leads, { parentTask: task, assignedBy: task.agent, projectId: p.id });
    logProject(p.id, 'Mara', `Gave the work to ${open(tasks)}.`);
    if (tasks.length) return { summary: `Preparing everything for ${leads.length} lead(s): ${open(tasks)}.`, outputLink: `/app#project?id=${p.id}` };
  }

  if (!asksForBusinesses(text)) return null;
  const p = projectFor(task, 'Opened this project. Andris searches now; the first 5 shops he finds, then every 10, go straight to Liva (look), Elina (email and message) and Janis (follow-up), then Arturs (demo website), Rita (chatbot) and Oskars (checks). Everything waits for your approval.');
  const search = done.find((t) => t.agent === 'Andris')
    ?? createTask({ agent: 'Andris', title: task.title, description: task.description, priority: task.priority, deadline: task.deadline, assignedBy: task.agent, parentTaskId: task.task_id, projectId: p.id });
  return { summary: `Started project ${p.id}: Andris is searching (${search.task_id}) and passes the shops to the rest of the team as he finds them.`, outputLink: `/app#project?id=${p.id}` };
}
