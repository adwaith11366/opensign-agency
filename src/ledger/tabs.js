// Two more tabs in the same Google Sheet as the ledger: Company mail and Websites.
// Each tab is written whole, and only when something in it changed.

import { createHash } from 'node:crypto';
import { getSetting, setSetting } from '../db/index.js';
import { formatLocal } from '../lib/time.js';
import { mailbook } from '../workflow/mailbook.js';
import { listWebsites } from '../workflow/websites.js';
import { listProjects, shopRows } from '../workflow/projects.js';

const local = (iso) => (iso ? formatLocal(new Date(iso)) : '');
const BOX = { to_send: 'Made, not sent', sent: 'Sent', received: 'Received' };

export const MAIL_TAB = 'Company mail';
export const SITES_TAB = 'Websites';
export const PROJECTS_TAB = 'Projects';

export function tabRows() {
  const order = { received: 0, to_send: 1, sent: 2 };
  const projects = listProjects();
  return {
    [PROJECTS_TAB]: [
      ['Project date', 'Project', 'Request', 'Project status', 'Shop', 'Kind', 'Address', 'Phone', 'Email', 'Instagram', 'Facebook', 'Opening hours', 'What they need', 'Look', 'Email', 'Message', 'Demo website', 'Chatbot', 'Checked', 'Follow-up', 'First email sent', 'Replies', 'Shop status', 'Updated'],
      ...projects.flatMap((p) => shopRows(p.id).map((r) => [local(p.created_at), p.id, p.title, p.status, r.lead.name, r.lead.category, r.lead.address, r.lead.phone, r.lead.email, r.lead.instagram, r.lead.facebook, r.lead.hours, r.lead.need, r.look, r.email, r.message, r.website, r.chatbot, r.checked, r.followup, r.sent, r.replies, r.lead.status, local(r.lead.updated_at)])),
    ],
    [MAIL_TAB]: [
      ['Box', 'Date', 'Business', 'From', 'To', 'Type', 'Subject', 'Message', 'Status', 'Task ID'],
      ...mailbook().sort((a, b) => order[a.box] - order[b.box]).map((m) => [BOX[m.box], local(m.at), m.business, m.from, m.to, m.kind, m.subject, String(m.body || '').slice(0, 5000), m.status, m.task_id]),
    ],
    [SITES_TAB]: [
      ['Name', 'Type', 'State', 'Address', 'Client email', 'Client status', 'Bookings', 'Made', 'Last edited', 'Task ID'],
      ...listWebsites().map((w) => [w.name, w.kind, w.state, w.online ? w.url : '(private until approved)', w.email, w.lead_status, w.bookings, local(w.created_at), local(w.edited_at), w.task_id]),
    ],
  };
}

let busy = false;
let problem = null;
export const tabsProblem = () => problem;

/** Send changed tabs to the sheet. Safe to call every minute. */
export async function syncTabs() {
  if (busy || process.env.LEDGER_SYNC === 'off') return 0;
  const sheets = await import('../bridges/sheets.js');
  if (!sheets.sheetsConfigured()) return 0;
  busy = true;
  let n = 0;
  try {
    for (const [tab, rows] of Object.entries(tabRows())) {
      const clean = rows.map((r) => r.map((c) => (c == null ? '' : c)));
      const hash = createHash('sha1').update(JSON.stringify(clean)).digest('hex');
      if (getSetting(`tab_hash_${tab}`) === hash) continue;
      await sheets.writeTab(tab, clean);
      setSetting(`tab_hash_${tab}`, hash);
      n++;
    }
    problem = null;
  } catch (err) {
    problem = String(err.message).slice(0, 300);
  } finally {
    busy = false;
  }
  return n;
}
