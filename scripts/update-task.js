// Moves a task to a new status in the ledger.
// Usage: npm run task:update -- --id OS-0001 --status "In Progress"
//        npm run task:update -- --id OS-0001 --status Blocked --reason "Waiting for client photos"
//        npm run task:update -- --id OS-0001 --status Completed --output https://...
import '../src/lib/env.js';
import { parseArgs } from 'node:util';
import { updateTask } from '../src/bridges/sheets.js';

const { values } = parseArgs({
  options: {
    id: { type: 'string' },
    status: { type: 'string' },
    reason: { type: 'string' },
    output: { type: 'string' },
  },
});

if (!values.id || !values.status) {
  console.error('Usage: npm run task:update -- --id OS-0001 --status "Queued|In Progress|Blocked|Completed" [--reason "..."] [--output <link>]');
  process.exit(1);
}

const changes = { status: values.status };
if (values.reason) changes.blockedReason = values.reason;
if (values.output) changes.outputLink = values.output;

try {
  const task = await updateTask(values.id, changes);
  console.log(`${task.taskId} is now ${task.status}.`);
} catch (err) {
  console.error('Could not update task:', err.message);
  process.exit(1);
}
