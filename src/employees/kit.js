// Reads each employee's installed ai-employees kit (employees/<id>/): its receipt, its role and the
// agency's own rules from the kit's "Corrections" section, which outrank the rest of the kit.
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, readFileSync } from 'node:fs';

const ROOT = new URL('../../employees/', import.meta.url);
const cache = new Map();

export function kitFor(id) {
  if (cache.has(id)) return cache.get(id);
  const receiptUrl = new URL(`${id}/.installed.json`, ROOT);
  if (!/^[a-z]+$/.test(id) || !existsSync(receiptUrl)) return null;
  const receipt = JSON.parse(readFileSync(receiptUrl, 'utf8'));
  const role = readFileSync(new URL(`${id}/ROLE.md`, ROOT), 'utf8').replace(/\r\n/g, '\n');
  const owns = (/^### \d\.1 What this role owns\n([\s\S]*?)(?=^#{2,3} )/m.exec(role)?.[1] || '')
    .split('\n')
    .map((l) => /^- \*\*(.+?)\*\*/.exec(l)?.[1])
    .filter(Boolean);
  const corrections = [...(/^## Corrections\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(role)?.[1] || '').matchAll(/^\d{4}-\d{2}-\d{2}: (.+)$/gm)].map((m) => m[1]);
  const kit = { slug: receipt.slug, version: receipt.version, installedOn: receipt.installed_on, owns, corrections };
  cache.set(id, kit);
  return kit;
}

/** The kit as instructions for the AI model. */
export function kitInstructions(id) {
  const kit = kitFor(id);
  if (!kit) return '';
  return `\n\nYour role comes from the ${kit.slug} kit ${kit.version}. It covers: ${kit.owns.join(' ')}
Guardrails from the kit: nothing is sent, published or spent without the Boss's release, and you never handle passwords or keys.
Agency rules, which outrank the kit: ${kit.corrections.join(' ')}`;
}

// Which employee is working right now, so every AI call it makes carries its own kit.
const current = new AsyncLocalStorage();
export const asEmployee = (id, fn) => current.run(id, fn);
export const withoutKit = (fn) => current.run(null, fn);
export const currentKitInstructions = () => (current.getStore() ? kitInstructions(current.getStore()) : '');
