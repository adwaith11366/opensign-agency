// Saves one setting into .env. What you paste is not shown.
// Usage: node scripts/set-key.js GROQ_API_KEY
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import readline from 'node:readline';

const CHECKS = {
  GROQ_API_KEY: [/^gsk_(?!.*gsk_)\w{20,100}$/, 'a Groq key starts with gsk_ and is pasted once'],
  TURSO_DATABASE_URL: [/^libsql:\/\/[\w.-]+$/, 'it starts with libsql://'],
  TURSO_AUTH_TOKEN: [/^[\w-]+\.[\w-]+\.[\w-]+$/, 'it is one long line with two dots in it'],
  MAIL_WEBHOOK_URL: [/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/, 'it starts with https://script.google.com/macros/s/ and ends with /exec'],
};
const name = process.argv[2];
if (!CHECKS[name]) {
  console.error(`Usage: node scripts/set-key.js <${Object.keys(CHECKS).join(' | ')}>`);
  process.exit(1);
}
const [pattern, hint] = CHECKS[name];
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const prompt = 'Paste ONCE, then Enter: ';
let muted = false;
rl._writeToOutput = (s) => {
  if (!muted) return rl.output.write(s);
  // Hidden: show the prompt and one star per character.
  rl.output.write(`\r\x1b[2K${prompt}[${rl.line.length} characters]`);
};
const ask = () => new Promise((resolve) => {
  rl.question(prompt, (a) => { muted = false; rl.output.write('\n'); resolve(a.trim()); });
  muted = true;
});
console.log(`Setting ${name}. The text stays hidden; you only see how long it is.`);
let value = await ask();
while (!pattern.test(value)) {
  console.log(`That doesn't look right: ${hint}. Try again, or press Ctrl+C to stop.`);
  value = await ask();
}
rl.close();
let text = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
const re = new RegExp(`^\\s*${name}\\s*=.*$`, 'm');
text = re.test(text) ? text.replace(re, () => `${name}=${value}`) : `${text.replace(/\s*$/, '')}\n${name}=${value}\n`;
writeFileSync('.env', text);
console.log(`Saved ${name} (${value.length} characters). You can go back to the chat.`);
