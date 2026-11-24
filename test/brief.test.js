import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDailyBrief } from '../src/reports/daily-brief.js';
import { formatLocal, parseLocal, formatDuration } from '../src/lib/time.js';
import { COLUMNS, columnLetter, rowToTask, taskToRow, validateTask } from '../src/ledger/schema.js';

const tasks = JSON.parse(readFileSync(new URL('./fixtures/sample-ledger.json', import.meta.url), 'utf8'));
// 2026-11-23 15:00 in Riga (UTC+2 in winter) = 13:00 UTC
const now = new Date('2026-11-23T13:00:00Z');

test('Riga local time round-trips', () => {
  assert.equal(formatLocal(now, 'Europe/Riga'), '2026-11-23 15:00:00');
  assert.equal(parseLocal('2026-11-23 15:00:00', 'Europe/Riga').toISOString(), now.toISOString());
  // summer time (UTC+3)
  assert.equal(parseLocal('2026-07-01 12:00', 'Europe/Riga').toISOString(), '2026-07-01T09:00:00.000Z');
});

test('durations read plainly', () => {
  assert.equal(formatDuration(150 * 60000), '2 h 30 min');
  assert.equal(formatDuration(null), '-');
});

test('ledger has the nine required columns first, in order', () => {
  assert.deepEqual(COLUMNS.slice(0, 9).map((c) => c.header), [
    'Task ID', 'Timestamp', 'Assigned By', 'Agent Name', 'Task Description',
    'Priority', 'Status', 'Output / Result Link', 'Completion Time',
  ]);
  assert.equal(columnLetter(0), 'A');
  assert.equal(columnLetter(26), 'AA');
  assert.deepEqual(rowToTask(taskToRow(tasks[0])), tasks[0]);
});

test('task validation rejects bad status', () => {
  assert.deepEqual(validateTask({ agentName: 'Mara', description: 'x', status: 'Done' }).length, 1);
  assert.deepEqual(validateTask({ agentName: 'Mara', description: 'x', status: 'Completed' }), []);
});

test('daily brief counts match the ledger', () => {
  const brief = buildDailyBrief(tasks, { now });
  assert.deepEqual(
    { done: brief.stats.completedToday, prog: brief.stats.inProgress, blocked: brief.stats.blocked, queued: brief.stats.queued, overdue: brief.stats.overdue },
    { done: 1, prog: 1, blocked: 1, queued: 1, overdue: 1 },
  );
  assert.match(brief.subject, /2026-11-23: 1 done, 1 in progress, 1 blocked/);
  assert.match(brief.html, /Waiting for the client&#39;s menu photos|Waiting for the client's menu photos/);
  assert.match(brief.text, /Andris \(Lead Scout\): done today 1, done 7 days 1, .*avg 2 h 30 min/);
});

test('brief escapes HTML in task text', () => {
  const brief = buildDailyBrief([{ ...tasks[1], description: '<script>x</script>' }], { now });
  assert.ok(!brief.html.includes('<script>x'));
});
