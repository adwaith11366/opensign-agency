// Mara, Project Manager: tasks given to her are split into tasks for the right specialists.
// With the AI model she plans; without it she routes by keywords to one employee.

import { aiAvailable, arr, generateJson, obj, str } from '../ai/index.js';
import { EMPLOYEES } from '../config/employees.js';
import { createTask } from '../workflow/tasks.js';
import { BlockedError } from '../workflow/errors.js';
import { buildAndSendBrief } from '../reports/brief-service.js';
import { AGENCY_CONTEXT } from './common.js';

const ROUTES = [
  [/lead|find|search|scout|prospect/i, 'Andris'],
  [/post|linkedin|outreach|email|message|write|copy/i, 'Elina'],
  [/repl(y|ied)|client said|quote|intake|requirement|call/i, 'Janis'],
  [/brand|logo|colou?r|font|design/i, 'Liva'],
  [/website|landing|page|site|build|demo/i, 'Arturs'],
  [/chat ?bot|faq|assistant/i, 'Rita'],
  [/audit|check|broken|speed|review/i, 'Oskars'],
];

export async function runMara(task) {
  const text = `${task.title}\n${task.description || ''}`;
  if (/daily brief|status (email|bulletin)/i.test(task.title)) {
    const r = await buildAndSendBrief(new Date(), task.task_id);
    if (!r.sent) throw new BlockedError(r.error);
    return { summary: `Sent "${r.subject}" to ${r.to}.`, outputLink: r.link };
  }

  let plan;
  if (aiAvailable()) {
    plan = await generateJson({
      system: `You are Mara, project manager at OpenSign AI.\n${AGENCY_CONTEXT}\nThe team:\n${EMPLOYEES.filter((e) => e.id !== 'mara')
        .map((e) => `- ${e.name}, ${e.title}`)
        .join('\n')}\nSplit the Boss's request into 1-5 concrete tasks, each for one employee, in the order they should happen. When the Boss wants businesses found (with or without emails or demo websites), create ONE task, for Andris: his search starts Elina's emails and Arturs's demo websites by itself. Keep the Boss's details (numbers, places, names) in the task text.`,
      prompt: text,
      schema: obj({
        tasks: arr(obj({
          agent: { type: 'string', enum: EMPLOYEES.filter((e) => e.id !== 'mara').map((e) => e.name) },
          title: str(),
          description: str(),
          priority: { type: 'string', enum: ['Low', 'Medium', 'High', 'Urgent'] },
        })),
        note: str('One sentence for the Boss'),
      }),
      effort: 'medium',
    });
  } else {
    const agent = ROUTES.find(([re]) => re.test(text))?.[1];
    if (!agent) {
      throw new BlockedError('I could not tell who should do this. Assign it to an employee directly, or start the AI model so I can plan it.');
    }
    plan = { tasks: [{ agent, title: task.title, description: task.description, priority: task.priority }], note: `Routed to ${agent} by keyword.` };
  }

  const created = plan.tasks.slice(0, 5).map((t) =>
    createTask({ ...t, deadline: task.deadline, assignedBy: 'Mara', parentTaskId: task.task_id }),
  );
  return {
    summary: `${plan.note} Delegated: ${created.map((c) => `${c.task_id} to ${c.agent}`).join(', ')}.`,
    outputLink: `/app#board?parent=${task.task_id}`,
  };
}
