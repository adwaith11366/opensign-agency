// Builds Mara's daily status brief from ledger rows.
// Pure function: tasks in, { subject, html, text, stats } out. No network calls here.

import { EMPLOYEES, findEmployee } from '../config/employees.js';
import { formatDuration, localDay, parseLocal, TIMEZONE } from '../lib/time.js';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function prettyDay(day) {
  const d = parseLocal(`${day} 12:00`);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

/**
 * @param {object[]} tasks  ledger rows (see ledger/schema.js)
 * @param {object} [opts]
 * @param {Date} [opts.now]
 * @param {Record<string, {label: string, value: string|number}[]>} [opts.kpis]
 *        extra agency KPIs per employee id (e.g. leads found today), added by later bridges
 * @param {string} [opts.dashboardUrl]
 */
export function buildDailyBrief(tasks, opts = {}) {
  const now = opts.now ?? new Date();
  const today = localDay(now);
  const weekAgo = now.getTime() - 7 * 864e5;
  const kpis = opts.kpis ?? {};

  const day = (s) => (s ? String(s).slice(0, 10) : '');
  const completedToday = tasks.filter((t) => t.status === 'Completed' && day(t.completionTime) === today);
  const inProgress = tasks.filter((t) => t.status === 'In Progress');
  const blocked = tasks.filter((t) => t.status === 'Blocked');
  const queued = tasks.filter((t) => t.status === 'Queued');
  const overdue = tasks.filter((t) => t.status !== 'Completed' && t.deadline && day(t.deadline) < today);
  const assignedToday = tasks.filter((t) => day(t.timestamp) === today);

  const perEmployee = EMPLOYEES.map((e) => {
    const mine = tasks.filter((t) => findEmployee(t.agentName)?.id === e.id);
    const doneWeek = mine.filter((t) => {
      const done = parseLocal(t.completionTime);
      return t.status === 'Completed' && done && done.getTime() >= weekAgo;
    });
    const durations = doneWeek
      .map((t) => parseLocal(t.completionTime) - parseLocal(t.timestamp))
      .filter((ms) => Number.isFinite(ms) && ms >= 0);
    const avg = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null;
    return {
      employee: e,
      completedToday: mine.filter((t) => t.status === 'Completed' && day(t.completionTime) === today).length,
      completedWeek: doneWeek.length,
      inProgress: mine.filter((t) => t.status === 'In Progress').length,
      blocked: mine.filter((t) => t.status === 'Blocked').length,
      queued: mine.filter((t) => t.status === 'Queued').length,
      avgCompletion: avg,
      extraKpis: kpis[e.id] ?? [],
    };
  });

  const stats = {
    day: today,
    completedToday: completedToday.length,
    inProgress: inProgress.length,
    blocked: blocked.length,
    queued: queued.length,
    overdue: overdue.length,
    assignedToday: assignedToday.length,
    total: tasks.length,
  };

  const subject =
    `OpenSign AI brief, ${today}: ${stats.completedToday} done, ` +
    `${stats.inProgress} in progress, ${stats.blocked} blocked`;

  return {
    subject,
    html: renderHtml({ today, stats, completedToday, inProgress, blocked, overdue, perEmployee, opts }),
    text: renderText({ today, stats, completedToday, inProgress, blocked, overdue, perEmployee, opts }),
    stats,
  };
}

// ---------- HTML (inline styles, so Gmail renders it) ----------

const C = {
  ink: '#1f2328',
  quiet: '#59636e',
  line: '#d8dee4',
  head: '#f3f4f6',
  good: '#1a7f37',
  info: '#0b6e99',
  bad: '#cf222e',
  warn: '#9a6700',
};

const cell = 'padding:6px 10px;border-bottom:1px solid ' + C.line + ';text-align:left;vertical-align:top;';
const th = cell + 'background:' + C.head + ';font-weight:600;font-size:12px;color:' + C.quiet + ';';

function table(headers, rows) {
  if (!rows.length) return `<p style="color:${C.quiet};margin:4px 0 16px;">None.</p>`;
  return (
    `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;font-size:13px;margin:4px 0 16px;">` +
    `<tr>${headers.map((h) => `<th style="${th}">${esc(h)}</th>`).join('')}</tr>` +
    rows.map((r) => `<tr>${r.map((c) => `<td style="${cell}">${c}</td>`).join('')}</tr>`).join('') +
    `</table>`
  );
}

const link = (url) => (url ? `<a href="${esc(url)}" style="color:${C.info};">open</a>` : '-');

function tile(label, value, colour) {
  return (
    `<td style="padding:10px 12px;border:1px solid ${C.line};border-radius:6px;width:20%;">` +
    `<div style="font-size:22px;font-weight:700;color:${colour};">${value}</div>` +
    `<div style="font-size:12px;color:${C.quiet};">${esc(label)}</div></td>`
  );
}

const short = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '...' : t; };

function mailHtml(opts, h2) {
  const { sent, received, toSend } = opts.mail;
  const sites = opts.websites ?? [];
  const more = (list) => (list.length > 30 ? `<p style="color:${C.quiet};font-size:12px;">and ${list.length - 30} more in the Company mail page.</p>` : '');
  return `${h2(`Client replies, last 24 hours (${received.length})`)}
${table(['Business', 'From', 'What they wrote'], received.slice(0, 30).map((m) => [esc(m.business), esc(m.from), esc(short(m.body, 1200))]))}${more(received)}
${h2(`Emails sent, last 24 hours (${sent.length})`)}
${table(['Business', 'To', 'Subject', 'Message', 'Status'], sent.slice(0, 30).map((m) => [esc(m.business), esc(m.to), esc(m.subject), esc(short(m.body, 400)), esc(m.status)]))}${more(sent)}
${h2(`Emails to send (${toSend.length})`)}
${table(['Business', 'To', 'Subject', 'Message', 'Status'], toSend.slice(0, 30).map((m) => [esc(m.business), esc(m.to), esc(m.subject), esc(short(m.body, 400)), esc(m.status)]))}${more(toSend)}
${h2(`Websites made, last 24 hours (${sites.length})`)}
${table(['Name', 'State', 'Address'], sites.slice(0, 30).map((w) => [esc(w.name), esc(w.state), w.online ? link(w.url) : 'private until approved']))}`;
}

function renderHtml({ today, stats, completedToday, inProgress, blocked, overdue, perEmployee, opts }) {
  const h2 = (t) => `<h2 style="font-size:15px;margin:20px 0 4px;color:${C.ink};">${esc(t)}</h2>`;
  const dash = opts.dashboardUrl
    ? `<p style="margin:16px 0 0;"><a href="${esc(opts.dashboardUrl)}" style="color:${C.info};">Open the Boss Command Center</a></p>`
    : '';

  const empRows = perEmployee.map((p) => {
    const extra = p.extraKpis.map((k) => `${esc(k.label)}: <b>${esc(k.value)}</b>`).join('<br>');
    return [
      `<b>${esc(p.employee.name)}</b><br><span style="color:${C.quiet};font-size:12px;">${esc(p.employee.title)}</span>`,
      String(p.completedToday),
      String(p.completedWeek),
      String(p.inProgress),
      p.blocked ? `<span style="color:${C.bad};font-weight:600;">${p.blocked}</span>` : '0',
      String(p.queued),
      esc(formatDuration(p.avgCompletion)),
      extra || `<span style="color:${C.quiet};">-</span>`,
    ];
  });

  return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#ffffff;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:${C.ink};">
<div style="max-width:760px;margin:0 auto;">
<div style="font-size:12px;color:${C.quiet};">OpenSign AI &middot; from Mara, Project Manager</div>
<h1 style="font-size:20px;margin:4px 0 16px;">Daily brief for ${esc(prettyDay(today))}</h1>
<table cellspacing="6" cellpadding="0" style="width:100%;border-collapse:separate;"><tr>
${tile('Completed today', stats.completedToday, C.good)}
${tile('In progress', stats.inProgress, C.info)}
${tile('Blocked', stats.blocked, stats.blocked ? C.bad : C.ink)}
${tile('Queued', stats.queued, C.ink)}
${tile('Overdue', stats.overdue, stats.overdue ? C.warn : C.ink)}
</tr></table>
${h2(`Blocked (${blocked.length})`)}
${table(
  ['Task', 'Employee', 'Description', 'Why blocked', 'Priority'],
  blocked.map((t) => [esc(t.taskId), esc(t.agentName), esc(t.description), esc(t.blockedReason || 'No reason given'), esc(t.priority)]),
)}
${h2(`Completed today (${completedToday.length})`)}
${table(
  ['Task', 'Employee', 'Description', 'Finished', 'Output'],
  completedToday.map((t) => [esc(t.taskId), esc(t.agentName), esc(t.description), esc(String(t.completionTime).slice(11, 16)), link(t.outputLink)]),
)}
${h2(`In progress (${inProgress.length})`)}
${table(
  ['Task', 'Employee', 'Description', 'Priority', 'Deadline'],
  inProgress.map((t) => [esc(t.taskId), esc(t.agentName), esc(t.description), esc(t.priority), esc(t.deadline || '-')]),
)}
${overdue.length ? h2(`Overdue (${overdue.length})`) + table(
  ['Task', 'Employee', 'Description', 'Deadline', 'Status'],
  overdue.map((t) => [esc(t.taskId), esc(t.agentName), esc(t.description), esc(t.deadline), esc(t.status)]),
) : ''}
${opts.mail ? mailHtml(opts, h2) : ''}
${h2('Employees')}
${table(['Employee', 'Done today', 'Done 7 days', 'In progress', 'Blocked', 'Queued', 'Avg time to finish', 'Agency KPIs'], empRows)}
<p style="font-size:12px;color:${C.quiet};margin-top:16px;">Built from the Google Sheet ledger (${stats.total} tasks in total, ${stats.assignedToday} assigned today). Times are ${esc(TIMEZONE)}.</p>
${dash}
</div></body></html>`;
}

// ---------- Plain-text fallback ----------

function renderText({ today, stats, completedToday, inProgress, blocked, overdue, perEmployee, opts }) {
  const lines = [];
  lines.push(`OpenSign AI daily brief, ${today}`);
  lines.push(
    `Completed today ${stats.completedToday} | In progress ${stats.inProgress} | Blocked ${stats.blocked} | Queued ${stats.queued} | Overdue ${stats.overdue}`,
  );
  const section = (title, list, fmt) => {
    lines.push('', `${title} (${list.length})`);
    if (!list.length) lines.push('  none');
    list.forEach((t) => lines.push('  ' + fmt(t)));
  };
  section('BLOCKED', blocked, (t) => `${t.taskId} ${t.agentName}: ${t.description} (why: ${t.blockedReason || 'no reason given'})`);
  section('COMPLETED TODAY', completedToday, (t) => `${t.taskId} ${t.agentName}: ${t.description}${t.outputLink ? ' ' + t.outputLink : ''}`);
  section('IN PROGRESS', inProgress, (t) => `${t.taskId} ${t.agentName}: ${t.description}`);
  if (overdue.length) section('OVERDUE', overdue, (t) => `${t.taskId} ${t.agentName}: ${t.description} (due ${t.deadline})`);
  if (opts.mail) {
    section('CLIENT REPLIES, LAST 24 HOURS', opts.mail.received, (m) => `${m.business} (${m.from}): ${short(m.body, 400)}`);
    section('EMAILS SENT, LAST 24 HOURS', opts.mail.sent, (m) => `${m.business} <${m.to}>: ${m.subject}`);
    section('EMAILS TO SEND', opts.mail.toSend, (m) => `${m.business} <${m.to}>: ${m.subject} (${m.status})`);
    section('WEBSITES MADE, LAST 24 HOURS', opts.websites ?? [], (w) => `${w.name}: ${w.state}${w.online ? ' ' + w.url : ''}`);
  }
  lines.push('', 'EMPLOYEES');
  perEmployee.forEach((p) => {
    const extra = p.extraKpis.map((k) => `${k.label} ${k.value}`).join(', ');
    lines.push(
      `  ${p.employee.name} (${p.employee.title}): done today ${p.completedToday}, done 7 days ${p.completedWeek}, in progress ${p.inProgress}, blocked ${p.blocked}, queued ${p.queued}, avg ${formatDuration(p.avgCompletion)}${extra ? ', ' + extra : ''}`,
    );
  });
  return lines.join('\n');
}
