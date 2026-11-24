// Ledger columns. The first nine are the ones the assignment requires, in its order.
// The last three are extra: the deadline, why a task is blocked, and when the row last changed.

export const LEDGER_TAB = 'Ledger';

export const COLUMNS = [
  { key: 'taskId', header: 'Task ID' },
  { key: 'timestamp', header: 'Timestamp' },
  { key: 'assignedBy', header: 'Assigned By' },
  { key: 'agentName', header: 'Agent Name' },
  { key: 'description', header: 'Task Description' },
  { key: 'priority', header: 'Priority' },
  { key: 'status', header: 'Status' },
  { key: 'outputLink', header: 'Output / Result Link' },
  { key: 'completionTime', header: 'Completion Time' },
  { key: 'deadline', header: 'Deadline' },
  { key: 'blockedReason', header: 'Blocked Reason' },
  { key: 'updatedAt', header: 'Updated At' },
];

export const STATUSES = ['Queued', 'In Progress', 'Blocked', 'Completed'];
export const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

export function columnLetter(index) {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export const LAST_COLUMN = columnLetter(COLUMNS.length - 1);

export function taskToRow(task) {
  return COLUMNS.map((c) => task[c.key] ?? '');
}

export function rowToTask(row) {
  const task = {};
  COLUMNS.forEach((c, i) => {
    task[c.key] = row[i] ?? '';
  });
  return task;
}

export function validateTask(task) {
  const errors = [];
  if (!task.agentName) errors.push('agentName is required');
  if (!task.description) errors.push('description is required');
  if (task.status && !STATUSES.includes(task.status)) {
    errors.push(`status must be one of: ${STATUSES.join(', ')}`);
  }
  if (task.priority && !PRIORITIES.includes(task.priority)) {
    errors.push(`priority must be one of: ${PRIORITIES.join(', ')}`);
  }
  return errors;
}
