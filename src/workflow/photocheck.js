// At start-up: every site the agency has made is checked with the photo check (photos/audit.js). Where a favourite
// card or a menu item shows something other than its name, the site's record is corrected and its pages (website,
// landing page, QR menu; draft or live) are drawn again, so sites made before the check are put right by themselves.

import { db } from '../db/index.js';
import { editOutput } from '../db/records.js';
import { auditPhotos } from '../photos/audit.js';
import { motionFor } from '../employees/motion.js';
import { writeSite } from '../employees/sitebuild.js';
import { getWorkspace, writePages } from './workspaces.js';

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

/** Returns how many sites were corrected, with what changed. */
export function checkAllSitePhotos() {
  const done = [];
  const sites = db.prepare("SELECT id, path, body FROM outputs WHERE kind = 'site' AND status != 'rejected' AND (body LIKE '%\"template\": \"cinematic\"%' OR body LIKE '%\"template\":\"cinematic\"%')").all();
  for (const o of sites) {
    const spec = parse(o.body);
    if (!spec?.slug) continue;
    const { spec: checked, fixed } = auditPhotos(spec);
    // A site made before motion styles gets its own, fitting the business.
    const next = spec.motion ? checked : { ...checked, motion: motionFor(spec) };
    if (!fixed.length && spec.motion) continue;
    editOutput(o.id, { body: JSON.stringify(next, null, 2) });
    const w = db.prepare('SELECT id, status FROM workspaces WHERE site_output_id = ?').get(o.id);
    try {
      if (w) writePages(getWorkspace(w.id), next, w.status === 'Published');
      else {
        const m = /^\/sites\/[a-z0-9-]+\/([a-z0-9.-]+\.html)?$/.exec(o.path || '');
        if (m) writeSite(next, m[1] || 'index.html');
      }
    } catch { /* the record is corrected; its pages are drawn right the next time they are saved */ }
    done.push({ slug: spec.slug, fixed: fixed.map((f) => `${f.label} → ${f.subject}`), motion: spec.motion ? null : next.motion });
  }
  return done;
}
