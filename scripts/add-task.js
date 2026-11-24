// Adds a task to the ledger from the command line.
// Usage: npm run task:add -- --agent Andris --desc "Find 20 cafes in Old Riga without a website" --priority High --deadline 2026-11-25
import '../src/lib/env.js';
import { parseArgs } from 'node:util';
import { addTask } from '../src/bridges/sheets.js';
import { findEmployee } from '../src/config/employees.js';

const { values } = parseArgs({
  options: {
    agent: { type: 'string' },
    desc: { type: 'string' },
    priority: { type: 'string', default: 'Medium' },
    deadline: { type: 'string' },
    by: { type: 'string', default: 'Boss' },
    status: { type: 'string', default: 'Queued' },
  },
});

const employee = findEmployee(values.agent);
if (!employee || !values.desc) {
  console.error('Usage: npm run task:add -- --agent <name> --desc "<what to do>" [--priority Low|Medium|High|Urgent] [--deadline YYYY-MM-DD] [--by Boss|Mara]');
  process.exit(1);
}

try {
  const task = await addTask({
    agentName: employee.name,
    description: values.desc,
    priority: values.priority,
    deadline: values.deadline,
    assignedBy: values.by,
    status: values.status,
  });
  console.log(`Added ${task.taskId} for ${task.agentName} (${task.priority}, ${task.status}).`);
} catch (err) {
  console.error('Could not add task:', err.message);
  process.exit(1);
}
