// Reset a workspace after a test or a demo: the client login, the conversation, Arturs's live changes log,
// what the client typed and uploaded, and the emails with this business go. The website stays, with our
// words, menu, photos and contact details back in place of the client's.

import { db, nowIso, tx } from '../db/index.js';
import { getOutput, editOutput } from '../db/records.js';
import { getDetails, originalContact, saveDetails } from '../employees/sitebuild.js';
import { getWorkspace, say, writePages } from './workspaces.js';
import { refresh } from './clientcontent.js';

export class ResetError extends Error {}

const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const CLIENT_PHOTO = 'Uploaded by the owner in their workspace';
const MAIL_KINDS = ['outreach', 'followup', 'reply', 'demo_message', 'finished_message', 'message'];

/** What a reset would clear, counted, for the Boss to see first. */
export function resetPreview(workspaceId) {
  const w = getWorkspace(workspaceId);
  if (!w) throw new ResetError('Workspace not found.');
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  const d = getDetails(w.lead_id);
  return {
    business: w.lead.name,
    messages: n('SELECT COUNT(*) n FROM workspace_messages WHERE workspace_id = ?', w.id),
    login: n('SELECT COUNT(*) n FROM client_accounts WHERE workspace_id = ?', w.id),
    photos: n("SELECT COUNT(*) n FROM media WHERE kind = 'photo' AND lead_id = ? AND source = ?", w.lead_id, CLIENT_PHOTO),
    details: [Object.keys(d.contact || {}).length && 'contact details', (d.site?.name || d.site?.copy || d.site?.signatures) && 'name and words', d.menu.length && 'menu'].filter(Boolean),
    emails: n(`SELECT COUNT(*) n FROM outputs WHERE lead_id = ? AND kind IN (${MAIL_KINDS.map(() => '?').join(',')})`, w.lead_id, ...MAIL_KINDS)
      + n('SELECT COUNT(*) n FROM received_messages WHERE lead_id = ?', w.lead_id),
  };
}

/** Clears it all (confirm must be the word RESET). The workspace and its website stay. */
export function resetWorkspace(workspaceId, { confirm = '' } = {}) {
  if (confirm !== 'RESET') throw new ResetError('Type RESET to confirm.');
  const w = getWorkspace(workspaceId);
  if (!w) throw new ResetError('Workspace not found.');
  const before = resetPreview(workspaceId);
  tx(() => {
    db.prepare('DELETE FROM workspace_messages WHERE workspace_id = ?').run(w.id);
    db.prepare('DELETE FROM client_accounts WHERE workspace_id = ?').run(w.id);
    db.prepare("DELETE FROM media WHERE kind = 'photo' AND lead_id = ? AND source = ?").run(w.lead_id, CLIENT_PHOTO);
    // Emails with this business: sent, received and drafts.
    db.prepare('DELETE FROM sent_messages WHERE lead_id = ?').run(w.lead_id);
    db.prepare('DELETE FROM received_messages WHERE lead_id = ?').run(w.lead_id);
    db.prepare(`DELETE FROM outputs WHERE lead_id = ? AND kind IN (${MAIL_KINDS.map(() => '?').join(',')})`).run(w.lead_id, ...MAIL_KINDS);
    // What the client typed: contact details, name and words, menu.
    saveDetails(w.lead_id, { ...getDetails(w.lead_id), contact: {}, site: {}, menu: [] });
    // Arturs's live changes log, the welcome, the client's approval.
    const extra = { ...w.extra };
    for (const k of ['live', 'liveDay', 'liveCount', 'welcomedAt', 'clientApprovedAt']) delete extra[k];
    db.prepare('UPDATE workspaces SET extra = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(extra), nowIso(), w.id);
  });
  // The website: our words, menu and photos (refresh), and the contact details we found.
  if (w.site_output_id) {
    refresh(w.id);
    const o = getOutput(w.site_output_id);
    const spec = parse(o?.body, null);
    if (spec?.slug) {
      const back = originalContact(spec, w.lead);
      writePages(getWorkspace(w.id), back, w.status === 'Published');
      editOutput(o.id, { body: JSON.stringify(back, null, 2) });
    }
  }
  say(w.id, 'Mara', 'Reset after testing: the client login, this conversation, the client\'s photos and details, and the emails with this business were cleared. The website shows our words, menu, photos and contact details again.');
  return { cleared: before };
}
