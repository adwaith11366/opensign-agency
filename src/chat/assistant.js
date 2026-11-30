// Boss chat with Mara (thread "mara") or any employee (thread = employee id).
// Answers come only from tool calls on the live database; the chat can also create tasks.

import { aiAvailable, aiProblem, toolChat } from '../ai/index.js';
import { EMPLOYEES, findEmployee } from '../config/employees.js';
import { db } from '../db/index.js';
import { mailbook } from '../workflow/mailbook.js';
import { listWebsites } from '../workflow/websites.js';
import { listProjects } from '../workflow/projects.js';
import { addChatMessage, getChatHistory, listLeads, listOutputs } from '../db/records.js';
import { countByStatus, createTask, getTask, getTaskEvents, listTasks } from '../workflow/tasks.js';
import { runningTasks } from '../workflow/worker.js';
import { agencyReport, rangeFor } from '../reports/agency.js';
import { formatLocal, localDay } from '../lib/time.js';
import { AGENCY_CONTEXT } from '../employees/common.js';
import { kitInstructions } from '../employees/kit.js';

const AGENTS = EMPLOYEES.map((e) => e.name);

const TOOLS = [
  {
    name: 'get_overview',
    description: 'Current state of the agency: task counts by status, what each employee is working on now, and today\'s totals (tasks completed, leads found, posts published, sites built, bookings). Use for "how many tasks are running" style questions.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_tasks',
    description: 'List tasks from the ledger with filters. Returns task id, title, employee, status, priority, deadline, blocked reason, created and completed times.',
    input_schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['Queued', 'In Progress', 'Blocked', 'Completed'] },
        agent: { type: 'string', enum: AGENTS },
        priority: { type: 'string', enum: ['Low', 'Medium', 'High', 'Urgent'] },
        period: { type: 'string', enum: ['today', 'week', 'all'], description: 'Limit to tasks created (or, with status Completed, completed) in this period. Default all.' },
        search: { type: 'string' },
        limit: { type: 'integer', description: 'Default 50' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_task',
    description: 'Full details of one task, including its output summary, output link and status history.',
    input_schema: { type: 'object', properties: { task_id: { type: 'string', description: 'For example OS-0012' } }, required: ['task_id'], additionalProperties: false },
  },
  {
    name: 'get_leads',
    description: 'Leads (potential client businesses) found by Andris, with name, category, address, contacts, source and status, plus the count.',
    input_schema: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ['today', 'week', 'all'], description: 'When the lead was found. Default today.' },
        status: { type: 'string' },
        limit: { type: 'integer', description: 'Default 50' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_posts',
    description: 'Social media posts written by Elina for the agency\'s own pages: drafts, approved and published, with platform. A post counts as published only after the Boss marks it published.',
    input_schema: {
      type: 'object',
      properties: { period: { type: 'string', enum: ['today', 'week', 'all'], description: 'Default today' } },
      additionalProperties: false,
    },
  },
  {
    name: 'employee_report',
    description: 'Per-employee report for today or the last 7 days: tasks completed, pending, in progress, blocked, average completion time and agency KPIs (leads, drafts, posts, sites, bookings). Use for "who completed the most tasks" questions.',
    input_schema: { type: 'object', properties: { period: { type: 'string', enum: ['day', 'week'] } }, required: ['period'], additionalProperties: false },
  },
  {
    name: 'get_mail',
    description: 'Company mail: emails to send, sent and received (client replies), newest first.',
    input_schema: { type: 'object', properties: { box: { type: 'string', enum: ['to_send', 'sent', 'received'] } }, required: ['box'], additionalProperties: false },
  },
  {
    name: 'get_projects',
    description: 'Projects (one per request like "find me 50 shops"): date, request, how many shops found, emails, messages, demo websites, chatbots, checks, follow-ups, sent, replies, status, and Mara\'s latest updates.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_websites',
    description: 'Every website the agency has made, with its state and address.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_pending_approvals',
    description: 'Outputs waiting for the Boss to approve: outreach drafts, posts, brand kits, demo sites, chatbots, replies.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'create_task',
    description: 'Create a new task in the ledger and assign it to an employee. Only use when the Boss asks for something to be done. "Content Writer" means Elina; "Project Manager" means Mara. To find businesses, create one task for Andris only: his search starts the emails, messages and demo websites by itself.',
    input_schema: {
      type: 'object',
      properties: {
        agent: { type: 'string', enum: AGENTS },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string', enum: ['Low', 'Medium', 'High', 'Urgent'] },
        deadline: { type: 'string', description: 'YYYY-MM-DD, or omit' },
      },
      required: ['agent', 'title', 'description', 'priority'],
      additionalProperties: false,
    },
  },
];

const local = (iso) => (iso ? formatLocal(new Date(iso)).slice(0, 16) : null);
const taskView = (t) => ({
  task_id: t.task_id,
  title: t.title,
  employee: t.agent,
  status: t.status,
  priority: t.priority,
  assigned_by: t.assigned_by,
  deadline: t.deadline,
  blocked_reason: t.blocked_reason,
  created: local(t.created_at),
  completed: local(t.completed_at),
  output: t.output_summary,
});

function periodRange(period) {
  if (!period || period === 'all') return {};
  return rangeFor(period === 'week' ? 'week' : 'day');
}

export function runTool(name, input, ctx) {
  switch (name) {
    case 'get_overview': {
      const report = agencyReport('day');
      const running = runningTasks();
      return {
        now: formatLocal(new Date()),
        task_counts: countByStatus(),
        running_now: EMPLOYEES.map((e) => {
          const id = running[e.name] || db.prepare("SELECT task_id FROM tasks WHERE agent = ? AND status = 'In Progress' ORDER BY id DESC LIMIT 1").get(e.name)?.task_id;
          const t = id ? getTask(id) : null;
          return { employee: e.name, current_task: t ? `${t.task_id}: ${t.title}` : null };
        }),
        today: report.totals,
      };
    }
    case 'list_tasks': {
      const r = periodRange(input.period);
      const rows = listTasks({
        status: input.status,
        agent: input.agent,
        priority: input.priority,
        q: input.search,
        since: r.since,
        until: r.until,
        dateField: input.status === 'Completed' ? 'completed_at' : 'created_at',
        limit: input.limit || 50,
      });
      return { count: rows.length, tasks: rows.map(taskView) };
    }
    case 'get_task': {
      const t = getTask(String(input.task_id).toUpperCase());
      if (!t) return { error: `No task ${input.task_id}` };
      return {
        ...taskView(t),
        description: t.description,
        output_link: t.output_link,
        started: local(t.started_at),
        history: getTaskEvents(t.task_id).map((e) => ({ at: local(e.at), by: e.actor, from: e.from_status, to: e.to_status, note: e.note })),
      };
    }
    case 'get_leads': {
      const r = periodRange(input.period || 'today');
      const rows = listLeads({ status: input.status, since: r.since, until: r.until, limit: input.limit || 50 });
      const total = db
        .prepare(`SELECT COUNT(*) n FROM leads ${r.since ? 'WHERE created_at >= ? AND created_at < ?' : ''}`)
        .get(...(r.since ? [r.since, r.until] : [])).n;
      return {
        period: input.period || 'today',
        count: total,
        leads: rows.map((l) => ({ name: l.name, category: l.category, address: l.address, email: l.email, phone: l.phone, instagram: l.instagram, facebook: l.facebook, source: l.source, need: l.need, priority: l.score, evidence: l.evidence, website: l.website, status: l.status, found: local(l.created_at) })),
      };
    }
    case 'get_posts': {
      const r = periodRange(input.period || 'today');
      const all = listOutputs({ kind: 'post', limit: 500 });
      const inRange = (iso) => !r.since || (iso && iso >= r.since && iso < r.until);
      const published = all.filter((p) => p.status === 'published' && inRange(p.published_at));
      const drafted = all.filter((p) => inRange(p.created_at));
      const byPlatform = (list) => list.reduce((m, p) => ({ ...m, [p.platform]: (m[p.platform] || 0) + 1 }), {});
      return {
        period: input.period || 'today',
        published_count: published.length,
        published_by_platform: byPlatform(published),
        published: published.map((p) => ({ title: p.title, platform: p.platform, published: local(p.published_at) })),
        written_count: drafted.length,
        written_by_platform: byPlatform(drafted),
        written: drafted.map((p) => ({ title: p.title, platform: p.platform, status: p.status })),
      };
    }
    case 'employee_report': {
      const rep = agencyReport(input.period === 'week' ? 'week' : 'day');
      return {
        range: rep.label,
        totals: rep.totals,
        employees: rep.employees.map((e) => ({
          employee: e.name,
          title: e.title,
          completed: e.completed,
          pending: e.pending,
          in_progress: e.inProgress,
          blocked: e.blocked,
          avg_completion_minutes: e.avgCompletionMs == null ? null : Math.round(e.avgCompletionMs / 60000),
          kpis: Object.fromEntries(e.kpis.map((k) => [k.label, k.value])),
        })),
      };
    }
    case 'get_mail': {
      const rows = mailbook().filter((m) => m.box === input.box);
      return { count: rows.length, mail: rows.slice(0, 25).map((m) => ({ business: m.business, from: m.from, to: m.to, subject: m.subject, text: String(m.body || '').slice(0, 300), status: m.status, at: local(m.at) })) };
    }
    case 'get_projects':
      return { projects: listProjects().slice(0, 15).map(({ id, title, status, created_at, wanted, found, emails, messages, websites, chatbots, checked, followups, sent, replies, working, blocked }) => ({ id, request: title, date: local(created_at), status, wanted, found, emails, messages, websites, chatbots, checked, followups, sent, replies, tasks_running: working, tasks_blocked: blocked })) };
    case 'get_websites':
      return { websites: listWebsites().slice(0, 60).map((w) => ({ name: w.name, kind: w.kind, state: w.state, address: w.online ? w.url : null, bookings: w.bookings })) };
    case 'list_pending_approvals': {
      const rows = listOutputs({ status: 'draft', limit: 100 });
      return { count: rows.length, items: rows.map((o) => ({ id: o.id, kind: o.kind, from: o.agent, title: o.title, platform: o.platform, task: o.task_id })) };
    }
    case 'create_task': {
      const t = createTask({ ...input, assignedBy: ctx.assignedBy });
      return { created: taskView(t) };
    }
    default:
      return { error: `Unknown tool ${name}` };
  }
}

function systemPrompt(thread) {
  const today = localDay();
  const tomorrow = localDay(new Date(Date.now() + 864e5));
  const who = thread === 'mara' ? findEmployee('mara') : findEmployee(thread);
  const role =
    thread === 'mara'
      ? 'You are Mara, the Project Manager (Chief of Staff). You know the whole team and answer for all of them.'
      : `You are ${who.name}, ${who.title}. Answer about your own work first (filter tools by agent "${who.name}"), but you may look up others when asked.`;
  return `${role}
${AGENCY_CONTEXT}
Team: ${EMPLOYEES.map((e) => `${e.name} (${e.title})`).join(', ')}.
You are talking to the Boss.
Rules:
- Every number, name and status you give must come from a tool result in this conversation. Call tools before answering; never guess or invent tasks, leads, posts or counts. If the data is empty, say so plainly.
- When asked to assign or create work, call create_task, then confirm the task id.
- Be brief and scannable: short sentences, one item per line when there are several. Name task ids.
- Give only the final answer: no thinking out loud, no corrections. After create_task, use the task id it returned.
- Write plain text: no Markdown, no asterisks, no # headings (the chat window shows text as typed).
Today is ${today} (Europe/Riga). Tomorrow is ${tomorrow}.${kitInstructions(who.id)}`;
}

/**
 * Handle one Boss message in a thread. Saves both sides of the exchange.
 * @returns {Promise<{reply: string, toolsUsed: string[], createdTasks: string[]}>}
 */
export async function chat(thread, message) {
  if (thread !== 'mara' && !findEmployee(thread)) throw new Error(`Unknown chat thread ${thread}`);
  addChatMessage(thread, 'user', message);
  if (!aiAvailable()) {
    const reply = `I can't answer right now: ${aiProblem()} The task board and reports work without me.`;
    addChatMessage(thread, 'assistant', reply);
    return { reply, toolsUsed: [], createdTasks: [] };
  }

  // Earlier turns as plain text; the new message is already the last saved row.
  const history = getChatHistory(thread, 13).map((m) => ({ role: m.role, content: m.content }));
  while (history.length && history[0].role !== 'user') history.shift();

  const toolsUsed = [];
  const createdTasks = [];
  const ctx = { assignedBy: thread === 'mara' ? 'Boss (chat)' : `Boss (chat with ${findEmployee(thread).name})` };
  const exec = (name, input) => {
    toolsUsed.push(name);
    try {
      const out = runTool(name, input, ctx);
      if (name === 'create_task' && out.created) createdTasks.push(out.created.task_id);
      return JSON.stringify(out);
    } catch (err) {
      return JSON.stringify({ error: err.message });
    }
  };
  let reply = await toolChat({ system: systemPrompt(thread), messages: history, tools: TOOLS, runTool: exec });
  // The chat window shows plain text; small models add Markdown anyway.
  reply = reply
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[*]\s+/gm, '- ')
    .trim();
  if (!reply) reply = 'I could not finish that answer. Please ask again in fewer words.';
  addChatMessage(thread, 'assistant', reply);
  return { reply, toolsUsed, createdTasks };
}
