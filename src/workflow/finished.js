// The "your website is finished" email. When the Boss publishes a client's site, Janis writes it: the live
// address (their own domain once connected), the QR menu and landing page if they have them, and how to sign in
// to their workspace. It waits in Approvals like every email that sells or delivers our work, and goes out only
// when the Boss approves and sends it.

import { readProfile } from '../security/crypto.js';
import { db } from '../db/index.js';
import { addOutput } from '../db/records.js';
import { bossName } from '../employees/common.js';
import { getWorkspace } from './workspaces.js';
import { baseUrl } from './packages.js';

const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };

/** The client's login for this workspace, with their profile, or null. */
const loginOf = (workspaceId) => {
  const a = db.prepare('SELECT email, profile, disabled FROM client_accounts WHERE workspace_id = ?').get(workspaceId);
  return a && !a.disabled ? { email: a.email || '', profile: readProfile(a.profile) } : null;
};

/** The text of the email (the Boss can still edit it before approving). */
export function finishedText(w) {
  const login = loginOf(w.id);
  const urls = w.publicUrls || {};
  const hello = login?.profile?.fullName ? `Hello ${login.profile.fullName.split(' ')[0]},` : 'Hello,';
  const blocks = [
    hello,
    `Your new website is finished and online:\n${urls.website || urls.landing || ''}`,
    urls.landing && urls.website ? `Your landing page:\n${urls.landing}` : '',
    urls.menu ? `Your QR menu (the codes on your tables open it):\n${urls.menu}` : '',
    login
      ? `In your workspace you can change your menu, photos, words and contact details yourself, and ask Arturs for changes. They show on your website as soon as you save.\nSign in at ${baseUrl()}/client with ${login.email}.`
      : 'Reply to this email and we will set up your own workspace, where you can change your menu, photos and details yourself.',
    'Thank you for working with us. If anything looks wrong, reply to this email and we will fix it.',
    bossName(),
  ].filter(Boolean);
  return `Subject: Your website is finished: ${w.lead.name}\n\n${blocks.join('\n\n')}`;
}

/**
 * Writes the email after publishing. An earlier one for this business that was never sent is replaced,
 * so publishing again never leaves two in Approvals.
 */
export function draftFinishedMessage(workspaceId) {
  const w = getWorkspace(workspaceId);
  if (!w || w.status !== 'Published') return null;
  db.prepare("DELETE FROM outputs WHERE kind = 'finished_message' AND lead_id = ? AND status IN ('draft', 'approved')").run(w.lead_id);
  return addOutput({ task_id: null, agent: 'Janis', kind: 'finished_message', title: `Website finished: ${w.lead.name}`, platform: 'Email', body: finishedText(w), lead_id: w.lead_id, client_slug: w.extra.slug || null, status: 'draft' });
}
