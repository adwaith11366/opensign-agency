// Asks for the Gmail address, app password and brief inbox, and saves them into .env.
// The password is not shown while you type.
// Usage: npm run setup:gmail
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import readline from 'node:readline';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let muted = false;
rl._writeToOutput = (s) => {
  if (!muted) rl.output.write(s);
  else if (s.includes('\n') || s.includes('\r')) rl.output.write('\n');
  else rl.output.write('*'.repeat(s.length));
};
const ask = (q, hide = false) =>
  new Promise((resolve) => {
    rl.question(q, (a) => {
      muted = false;
      resolve(a.trim());
    });
    muted = hide;
  });

const email = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

console.log('Gmail setup for the daily brief. Press Ctrl+C to cancel.\n');
let user = '';
while (!email.test(user)) user = await ask('Gmail address that sends the brief: ');
let pass = '';
while ((pass = pass.replace(/\s+/g, '')).length !== 16) {
  if (pass) console.log(`That was ${pass.length} characters; a Gmail app password has 16. Try again.`);
  pass = await ask('16-letter app password (hidden): ', true);
}
let to = await ask(`Inbox that receives the brief [${user}]: `);
if (to && !email.test(to)) to = user;
rl.close();

const file = '.env';
let text = existsSync(file) ? readFileSync(file, 'utf8') : '';
const set = (key, value) => {
  const line = `${key}=${value}`;
  const re = new RegExp(`^\\s*${key}\\s*=.*$`, 'm');
  text = re.test(text) ? text.replace(re, line) : `${text.replace(/\s*$/, '')}\n${line}\n`;
};
set('GMAIL_USER', user);
set('GMAIL_APP_PASSWORD', pass);
set('BRIEF_TO', to || user);
writeFileSync(file, text);
console.log(`\nSaved to .env: GMAIL_USER, GMAIL_APP_PASSWORD (hidden), BRIEF_TO=${to || user}`);
console.log('You can close this tab. Tell Claude "saved".');
