// Starts OpenSign AI: the Boss Command Center, the worker and the daily brief schedule.
// Usage: npm start
import './src/lib/env.js';
import { restoreFiles } from './src/employees/common.js';
import { upgradeMediaAddresses } from './src/photos/library.js';
import { purgeOldBookings } from './src/workflow/bookings.js';
import { checkAllSitePhotos } from './src/workflow/photocheck.js';
import { createApp } from './src/server/app.js';
import { startWorker } from './src/workflow/worker.js';
import { maybeSendScheduledBrief } from './src/reports/brief-service.js';
import { collectReplies, refreshMailStatus } from './src/workflow/mailbox.js';
import { processQueue } from './src/workflow/launch.js';
import { encryptAtRest } from './src/security/migrate.js';
import { keyInfo } from './src/security/crypto.js';
import { purgeAudit } from './src/security/audit.js';
import { syncTabs } from './src/ledger/tabs.js';
import { retryUnsynced } from './src/ledger/sync.js';
import { aiProblem, MODEL, refreshAiStatus } from './src/ai/index.js';

const port = Number(process.env.PORT) || 3000;
// Old numbered photo addresses (/media/12) become long random ones in every stored page, before the pages are put on disk.
const upgraded = upgradeMediaAddresses();
if (upgraded) console.log(`Moved ${upgraded} page(s) to private photo addresses`);
const restored = restoreFiles();
if (restored) console.log(`Restored ${restored} stored file(s)`);
// The photo check over every site made before it existed: a picture that does not show its label is replaced.
try { for (const d of checkAllSitePhotos()) console.log(`Site check: ${d.slug}: ${[d.fixed.join(', '), d.motion && `motion style ${Object.values(d.motion).join('/')}`].filter(Boolean).join('; ')}`); } catch (err) { console.error('[photo check]', err.message); }
const app = createApp();

// Only this PC can connect directly; the public reaches it through the tunnel.
app.listen(port, process.env.HOST || '127.0.0.1', async () => {
  console.log(`OpenSign AI running at http://localhost:${port}`);
  const ok = await refreshAiStatus();
  console.log(`  AI: ${ok ? `on (${MODEL})` : `off (${aiProblem()})`}`);
  // Notice when Ollama is started or stopped.
  setInterval(() => refreshAiStatus().catch(() => {}), 30000);
  const waiting = retryUnsynced();
  if (waiting) console.log(`  Ledger: sending ${waiting} task(s) to the Google Sheet`);
  // Encryption at rest: anything stored before it was on (or under an old key) is encrypted now.
  try {
    const n = encryptAtRest();
    const k = keyInfo();
    console.log(`  Data encryption: AES-256-GCM, key ${k.keyId}${k.derivedFromSessionSecret ? ' (derived from SESSION_SECRET: set DATA_ENCRYPTION_KEY)' : ''}${n ? `, ${n} value(s) encrypted now` : ''}`);
  } catch (err) { console.error('[encryption]', err.message); }
  startWorker();
  // GDPR: bookings older than each restaurant's keep period are deleted, at start and every hour.
  const purge = () => { try { const n = purgeOldBookings(); if (n) console.log(`[bookings] deleted ${n} old booking(s)`); } catch (err) { console.error('[bookings]', err.message); } };
  purge();
  setInterval(purge, 3600000);
  // The audit log keeps 365 days.
  setInterval(() => { try { purgeAudit(); } catch (err) { console.error('[audit]', err.message); } }, 3600000);
  // Client replies and the mail script's status, every 10 minutes.
  const mail = async () => {
    await refreshMailStatus();
    const n = await collectReplies();
    if (n) console.log(`[mail] ${n} new reply task(s)`);
  };
  const runMail = () => mail().catch((err) => console.error('[mail]', err.message));
  runMail();
  setInterval(runMail, 600000);
  // Send all approved: picks up after a restart, and the next day once a daily limit was reached.
  const queue = () => processQueue().then((n) => n && console.log(`[launch] sent ${n} approved email(s)`)).catch((err) => console.error('[launch]', err.message));
  queue();
  setInterval(queue, 300000);
  // Once a minute: daily brief when it's due, and re-send any ledger rows that failed to sync.
  setInterval(() => {
    maybeSendScheduledBrief().catch((err) => console.error('[brief]', err));
    retryUnsynced();
    syncTabs().catch((err) => console.error('[sheet]', err.message));
  }, 60000);
});
