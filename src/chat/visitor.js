// The customer chatbot Rita installs on client sites. Answers only from the client's knowledge file
// and records a booking when a visitor gives name, contact and time.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateJson, obj, str } from '../ai/index.js';
import { addBooking } from '../db/records.js';
import { withoutKit } from '../employees/kit.js';
import { SITES_DIR } from '../employees/common.js';

export function loadKnowledge(slug) {
  const file = join(SITES_DIR, slug, 'chatbot.json');
  if (!/^[a-z0-9-]+$/.test(slug) || !existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * @param {string} slug client site
 * @param {{role:'user'|'assistant', content:string}[]} history  earlier turns (most recent last)
 * @param {string} message
 */
export async function answerVisitor(slug, history, message) {
  const kb = loadKnowledge(slug);
  if (!kb) throw new Error('This site has no chatbot yet.');
  const transcript = history
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'Visitor' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const out = await withoutKit(() => generateJson({
    system: `You are the website assistant for ${kb.business_name}. Answer visitors' questions using ONLY the facts below. If the answer is not there, say you don't know and give the contact: ${kb.escalation_contact}. Reply in the visitor's language (${(kb.languages || []).join(', ') || 'any'}). Keep answers under 80 words.
To make a booking you need: name, a phone or email, and the date and time (and party size for tables). Ask for what is missing. Booking rules: ${kb.booking_instructions}
FACTS:\n${(kb.facts || []).map((f) => `- ${f.topic}: ${f.answer}`).join('\n')}`,
    prompt: `${transcript ? `Conversation so far:\n${transcript}\n\n` : ''}Visitor: ${message}`,
    schema: obj({
      reply: str(),
      booking_complete: { type: 'boolean', description: 'True only when name, contact and date/time are all known' },
      name: str(),
      contact: str(),
      when: str(),
      party_size: str(),
    }),
    effort: 'low',
    maxTokens: 2000,
  }));

  let booking = null;
  // On a demo nothing is booked for real.
  if (!kb.demo && out.booking_complete && out.name && out.contact && out.when) {
    booking = addBooking({
      client_slug: slug,
      name: out.name,
      contact: out.contact,
      when_text: out.when,
      party_size: out.party_size,
      message: message.slice(0, 500),
      source: 'chatbot',
    });
  }
  return { reply: out.reply, booking };
}
