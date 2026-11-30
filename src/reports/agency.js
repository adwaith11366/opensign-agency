// Agency reports, all computed from the database at request time (no stored numbers).

import { db } from '../db/index.js';
import { mailbook } from '../workflow/mailbook.js';
import { listWebsites } from '../workflow/websites.js';
import { EMPLOYEES } from '../config/employees.js';
import { localDay, parseLocal } from '../lib/time.js';

/** ISO range [since, until) for a Riga calendar day, or for the 7 days ending today. */
export function rangeFor(period = 'day', now = new Date()) {
  const today = localDay(now);
  const start = parseLocal(`${today} 00:00`);
  const end = new Date(start.getTime() + 864e5);
  if (period === 'week') {
    const weekStart = parseLocal(`${localDay(new Date(start.getTime() - 6 * 864e5 + 3600e3))} 00:00`);
    return { since: weekStart.toISOString(), until: end.toISOString(), label: `${localDay(weekStart)} to ${today}` };
  }
  return { since: start.toISOString(), until: end.toISOString(), label: today };
}

const count = (sql, ...args) => db.prepare(sql).get(...args).n;

/** Agency-specific KPIs per employee for a time range. */
export function employeeKpis(since, until) {
  const out = (kind, extra = '') =>
    count(`SELECT COUNT(*) n FROM outputs WHERE kind = ? AND created_at >= ? AND created_at < ? ${extra}`, kind, since, until);
  const leads = count('SELECT COUNT(*) n FROM leads WHERE created_at >= ? AND created_at < ?', since, until);
  const leadsEmail = count('SELECT COUNT(*) n FROM leads WHERE email IS NOT NULL AND created_at >= ? AND created_at < ?', since, until);
  const postsPublished = count(
    "SELECT COUNT(*) n FROM outputs WHERE kind = 'post' AND status = 'published' AND published_at >= ? AND published_at < ?",
    since,
    until,
  );
  const messagesSent = count(
    "SELECT COUNT(*) n FROM outputs WHERE kind = 'outreach' AND status = 'sent' AND published_at >= ? AND published_at < ?",
    since,
    until,
  );
  return {
    mara: [
      { label: 'Tasks delegated', value: count("SELECT COUNT(*) n FROM tasks WHERE assigned_by = 'Mara' AND created_at >= ? AND created_at < ?", since, until) },
      { label: 'Daily briefs sent', value: count("SELECT COUNT(*) n FROM tasks WHERE agent = 'Mara' AND title LIKE 'Daily brief%' AND status = 'Completed' AND completed_at >= ? AND completed_at < ?", since, until) },
    ],
    andris: [
      { label: 'Leads found', value: leads },
      { label: 'Leads with email', value: leadsEmail },
    ],
    elina: [
      { label: 'Outreach drafts', value: out('outreach') },
      { label: 'Messages sent', value: messagesSent },
      { label: 'Post drafts', value: out('post') },
      { label: 'Posts published', value: postsPublished },
    ],
    janis: [
      { label: 'Replies handled', value: out('reply') },
      { label: 'Briefs written', value: out('brief') },
    ],
    liva: [{ label: 'Brand kits', value: out('brand_kit') }],
    arturs: [{ label: 'Demo sites built', value: out('site') }],
    rita: [
      { label: 'Chatbots set up', value: out('chatbot') },
      { label: 'Bookings taken', value: count('SELECT COUNT(*) n FROM bookings WHERE created_at >= ? AND created_at < ?', since, until) },
    ],
    oskars: [{ label: 'Site audits', value: out('audit') }],
  };
}

function avg(nums) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

/** Per-employee and agency summary for 'day' or 'week'. */
export function agencyReport(period = 'day', now = new Date()) {
  const { since, until, label } = rangeFor(period, now);
  const kpis = employeeKpis(since, until);
  const employees = EMPLOYEES.map((e) => {
    const completed = db
      .prepare("SELECT created_at, completed_at FROM tasks WHERE agent = ? AND status = 'Completed' AND completed_at >= ? AND completed_at < ?")
      .all(e.name, since, until);
    const byStatus = Object.fromEntries(
      db.prepare('SELECT status, COUNT(*) n FROM tasks WHERE agent = ? GROUP BY status').all(e.name).map((r) => [r.status, r.n]),
    );
    return {
      id: e.id,
      name: e.name,
      title: e.title,
      completed: completed.length,
      pending: (byStatus.Queued ?? 0) + (byStatus['In Progress'] ?? 0) + (byStatus.Blocked ?? 0),
      queued: byStatus.Queued ?? 0,
      inProgress: byStatus['In Progress'] ?? 0,
      blocked: byStatus.Blocked ?? 0,
      avgCompletionMs: avg(completed.map((t) => Date.parse(t.completed_at) - Date.parse(t.created_at))),
      kpis: kpis[e.id] ?? [],
    };
  });

  const totals = {
    created: count('SELECT COUNT(*) n FROM tasks WHERE created_at >= ? AND created_at < ?', since, until),
    completed: count("SELECT COUNT(*) n FROM tasks WHERE status = 'Completed' AND completed_at >= ? AND completed_at < ?", since, until),
    queued: count("SELECT COUNT(*) n FROM tasks WHERE status = 'Queued'"),
    inProgress: count("SELECT COUNT(*) n FROM tasks WHERE status = 'In Progress'"),
    blocked: count("SELECT COUNT(*) n FROM tasks WHERE status = 'Blocked'"),
    leads: kpis.andris[0].value,
    postsPublished: kpis.elina[3].value,
    sitesBuilt: kpis.arturs[0].value,
    bookings: kpis.rita[1].value,
  };

  // Daily series for charts: last 7 days (or 14 for the weekly view).
  const days = period === 'week' ? 14 : 7;
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = rangeFor('day', new Date(Date.parse(until) - 1 - i * 864e5));
    series.push({
      day: d.label,
      completed: count("SELECT COUNT(*) n FROM tasks WHERE status = 'Completed' AND completed_at >= ? AND completed_at < ?", d.since, d.until),
      created: count('SELECT COUNT(*) n FROM tasks WHERE created_at >= ? AND created_at < ?', d.since, d.until),
      leads: count('SELECT COUNT(*) n FROM leads WHERE created_at >= ? AND created_at < ?', d.since, d.until),
    });
  }

  const leads = db
    .prepare('SELECT id, name, category, address, email, phone, instagram, facebook, source, status, created_at FROM leads WHERE created_at >= ? AND created_at < ? ORDER BY id DESC')
    .all(since, until);
  const posts = db
    .prepare("SELECT id, platform, title, status, created_at, published_at FROM outputs WHERE kind = 'post' AND ((created_at >= ? AND created_at < ?) OR (published_at >= ? AND published_at < ?)) ORDER BY id DESC")
    .all(since, until, since, until);

  const inRange = (at) => at >= since && at < until;
  const mail = mailbook().filter((m) => inRange(m.at));
  const websites = listWebsites().filter((w) => inRange(w.created_at)).map(({ page, ...w }) => w);
  return { period, label, since, until, totals, employees, series, leads, posts, mail, websites };
}

/** CSV of the report (one row per employee, then lead and post rows). */
export function reportCsv(report) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [];
  lines.push(`OpenSign AI report,${q(report.label)}`);
  lines.push('');
  lines.push(['Employee', 'Title', 'Completed', 'Pending', 'In progress', 'Blocked', 'Avg completion (min)', 'KPIs'].map(q).join(','));
  for (const e of report.employees) {
    lines.push(
      [e.name, e.title, e.completed, e.pending, e.inProgress, e.blocked, e.avgCompletionMs == null ? '' : Math.round(e.avgCompletionMs / 60000), e.kpis.map((k) => `${k.label}: ${k.value}`).join('; ')]
        .map(q)
        .join(','),
    );
  }
  lines.push('');
  lines.push(['Lead', 'Category', 'Address', 'Email', 'Phone', 'Source', 'Status', 'Found at'].map(q).join(','));
  for (const l of report.leads) lines.push([l.name, l.category, l.address, l.email, l.phone, l.source, l.status, l.created_at].map(q).join(','));
  lines.push('');
  lines.push(['Post', 'Platform', 'Status', 'Created', 'Published'].map(q).join(','));
  for (const p of report.posts) lines.push([p.title, p.platform, p.status, p.created_at, p.published_at].map(q).join(','));
  lines.push('');
  lines.push(['Mail', 'Business', 'To', 'Subject', 'Status', 'When'].map(q).join(','));
  for (const m of report.mail) lines.push([m.kind, m.business, m.to, m.subject, m.status, m.at].map(q).join(','));
  lines.push('');
  lines.push(['Website', 'State', 'Address', 'Made'].map(q).join(','));
  for (const w of report.websites) lines.push([w.name, w.state, w.url, w.created_at].map(q).join(','));
  return lines.join('\r\n');
}
