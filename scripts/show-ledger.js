// Prints the Google Sheet ledger as it stands (reads the sheet itself, not the database).
// Usage: npm run ledger
import '../src/lib/env.js';
import { listTasks } from '../src/bridges/sheets.js';

try {
  const rows = await listTasks();
  console.log(`${rows.length} row(s) in the Ledger tab`);
  for (const r of rows) {
    console.log(`${r.taskId} | ${r.timestamp} | ${r.assignedBy} | ${r.agentName} | ${r.priority} | ${r.status} | ${r.completionTime || '-'} | ${r.description.slice(0, 60)}`);
  }
} catch (err) {
  console.error('Could not read the ledger:', err.message);
  process.exit(1);
}
