// Mara's daily brief from the live database: builds it, logs it as a Mara task, and emails it.

import { join } from 'node:path';
import { db, getSetting, setSetting } from '../db/index.js';
import { buildDailyBrief } from './daily-brief.js';
import { employeeKpis, rangeFor } from './agency.js';
import { mailForBrief } from '../workflow/mailbook.js';
import { listWebsites } from '../workflow/websites.js';
import { toLedgerTask } from '../ledger/sync.js';
import { createTask, setStatus } from '../workflow/tasks.js';
import { FILES_DIR, writeFile } from '../employees/common.js';
import { localDay } from '../lib/time.js';
import { emailConfigured } from '../bridges/email.js';

export { emailConfigured };


/** @param {string} [excludeTaskId] the brief's own task, left out of its counts */
export function buildBriefFromDb(now = new Date(), excludeTaskId = null) {
  const tasks = db.prepare('SELECT * FROM tasks WHERE task_id IS NOT ? ORDER BY id').all(excludeTaskId).map(toLedgerTask);
  const { since, until } = rangeFor('day', now);
  return buildDailyBrief(tasks, {
    now,
    kpis: employeeKpis(since, until),
    mail: mailForBrief(now),
    websites: listWebsites().filter((w) => w.created_at >= new Date(now.getTime() - 864e5).toISOString()),
    dashboardUrl: process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, '')}/app` : undefined,
  });
}

/**
 * Build today's brief, save the preview, and email it if Gmail is set up.
 * Returns { sent, subject, link, error? }. Does not touch tasks.
 */
export async function buildAndSendBrief(now = new Date(), excludeTaskId = null) {
  const day = localDay(now);
  const brief = buildBriefFromDb(now, excludeTaskId);
  writeFile(join(FILES_DIR, 'briefs'), `${day}.html`, brief.html);
  const link = `/files/briefs/${day}.html`;
  if (!emailConfigured()) {
    return {
      sent: false,
      subject: brief.subject,
      link,
      error: 'Gmail is not set up (GMAIL_USER and GMAIL_APP_PASSWORD in .env). Preview saved; press Retry after setup.',
    };
  }
  try {
    const { sendMail } = await import('../bridges/email.js');
    const res = await sendMail({ subject: brief.subject, html: brief.html, text: brief.text });
    setSetting('last_brief_day', day);
    return { sent: true, subject: brief.subject, link, to: res.accepted.join(', ') };
  } catch (err) {
    return { sent: false, subject: brief.subject, link, error: `Email failed: ${err.message}` };
  }
}

/**
 * Scheduled brief: logged in the ledger as a Mara task that ends Completed (sent) or Blocked (with the reason).
 */
export async function sendDailyBrief({ actor = 'Mara', now = new Date() } = {}) {
  const task = createTask({
    title: `Daily brief for ${localDay(now)}`,
    description: 'Build the status bulletin from the ledger and email it to the Boss.',
    agent: 'Mara',
    priority: 'Medium',
    assignedBy: actor,
  });
  // Mark it In Progress straight away so the worker doesn't pick it up as well.
  setStatus(task.task_id, 'In Progress', { actor: 'Mara' });
  const r = await buildAndSendBrief(now, task.task_id);
  if (r.sent) {
    setStatus(task.task_id, 'Completed', { actor: 'Mara', outputLink: r.link, outputSummary: `Sent "${r.subject}" to ${r.to}` });
  } else {
    setStatus(task.task_id, 'Blocked', { actor: 'Mara', outputLink: r.link, blockedReason: r.error });
  }
  return { ...r, taskId: task.task_id };
}

/** Called every minute: sends the brief once a day after BRIEF_TIME (default 08:00 Riga time). */
export async function maybeSendScheduledBrief(now = new Date()) {
  const day = localDay(now);
  const [h, m] = (process.env.BRIEF_TIME || '08:00').split(':').map(Number);
  const local = new Intl.DateTimeFormat('en-GB', { timeZone: process.env.AGENCY_TIMEZONE || 'Europe/Riga', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(now)
    .split(':')
    .map(Number);
  const due = local[0] > h || (local[0] === h && local[1] >= m);
  if (!due || getSetting('last_brief_attempt_day') === day) return null;
  setSetting('last_brief_attempt_day', day);
  return sendDailyBrief({ actor: 'Mara (schedule)', now });
}
