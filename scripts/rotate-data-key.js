// Key rotation for encryption at rest.
// 1. Make a new key:   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
// 2. Set DATA_ENCRYPTION_KEY_OLD to the current key and DATA_ENCRYPTION_KEY to the new one.
// 3. Run:              node scripts/rotate-data-key.js
// 4. When it reports 0 left, remove DATA_ENCRYPTION_KEY_OLD.
import '../src/lib/env.js';
import { keyInfo } from '../src/security/crypto.js';
import { encryptAtRest } from '../src/security/migrate.js';

const n = encryptAtRest();
console.log(`Re-encrypted ${n} value(s) with key ${keyInfo().keyId}. Run again: it should report 0.`);
