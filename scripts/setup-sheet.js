// One-time setup: creates the Ledger tab with headers, dropdowns and status colours.
// Usage: npm run setup:sheet
import '../src/lib/env.js';
import { ensureLedger, getClient } from '../src/bridges/sheets.js';

try {
  const { serviceEmail } = getClient();
  const { spreadsheetId } = await ensureLedger();
  console.log('Ledger is ready.');
  console.log(`  Sheet:           https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`);
  console.log(`  Service account: ${serviceEmail}`);
} catch (err) {
  console.error('Setup failed:', err.message);
  if (/permission|403/i.test(err.message)) {
    console.error('Share the sheet with the service account email above as an Editor, then run this again.');
  }
  process.exit(1);
}
