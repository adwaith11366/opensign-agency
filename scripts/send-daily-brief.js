// Mara's daily brief: reads the ledger, builds the email, sends it.
// Usage: npm run brief                     reads the live ledger and sends the email
//        npm run brief:preview             reads the live ledger, writes out/brief.html, sends nothing
//        node scripts/send-daily-brief.js --dry-run --fixture test/fixtures/sample-ledger.json
//                                          offline preview from a test file (no Google access needed)
import '../src/lib/env.js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { buildDailyBrief } from '../src/reports/daily-brief.js';

const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    fixture: { type: 'string' },
    now: { type: 'string' },
  },
});

try {
  let tasks;
  if (values.fixture) {
    if (!values['dry-run']) throw new Error('--fixture is for previews only; add --dry-run.');
    tasks = JSON.parse(readFileSync(values.fixture, 'utf8'));
  } else {
    const { listTasks } = await import('../src/bridges/sheets.js');
    tasks = await listTasks();
  }

  const now = values.now ? new Date(values.now) : new Date();
  const brief = buildDailyBrief(tasks, { now, dashboardUrl: process.env.DASHBOARD_URL });

  if (values['dry-run']) {
    mkdirSync('out', { recursive: true });
    writeFileSync('out/brief.html', brief.html);
    writeFileSync('out/brief.txt', brief.text);
    console.log(`Subject: ${brief.subject}`);
    console.log('Preview written to out/brief.html and out/brief.txt. Nothing was sent.');
  } else {
    const { sendMail } = await import('../src/bridges/email.js');
    const res = await sendMail({ subject: brief.subject, html: brief.html, text: brief.text });
    console.log(`Sent "${brief.subject}" to ${res.accepted.join(', ')}.`);
  }
} catch (err) {
  console.error('Daily brief failed:', err.message);
  process.exit(1);
}
