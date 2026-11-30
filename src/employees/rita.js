// Rita, Chatbot Engineer: builds the client's chatbot knowledge from the site and brief,
// adds the chat widget to the page, and tests it with real questions.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arr, generateJson, obj, str } from '../ai/index.js';
import { addOutput } from '../db/records.js';
import { answerVisitor } from '../chat/visitor.js';
import { BlockedError } from '../workflow/errors.js';
import { isChatbotBatch, addChatbots } from './crew.js';
import { AGENCY_CONTEXT, SITES_DIR, clientSlugFromText, latestClientOutput, requireAi, taskContext, writeFile } from './common.js';

const pageText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export async function runRita(task) {
  if (isChatbotBatch(task)) return addChatbots(task);
  requireAi('Rita');
  const ctx = taskContext(task);
  const slug = ctx.clientSlug || clientSlugFromText(ctx.text) || latestClientOutput(null, 'site')?.client_slug;
  const siteFile = slug ? join(SITES_DIR, slug, 'index.html') : null;
  if (!siteFile || !existsSync(siteFile)) {
    throw new BlockedError('No demo site found for this client. Arturs has to build the site first (or name the client in the task).');
  }
  const html = readFileSync(siteFile, 'utf8');
  const brief = latestClientOutput(slug, 'brief');

  const kb = await generateJson({
    system: `You are Rita, chatbot engineer at OpenSign AI.\n${AGENCY_CONTEXT}\nBuild the knowledge file for a client's website chatbot. Use only facts that appear in the page or the brief. Facts marked as placeholders ([... confirm with owner]) must NOT become facts; list them in open_questions instead.`,
    prompt: `Website text:\n${pageText(html).slice(0, 30000)}\n\nRequirements brief:\n${brief?.body || '(none)'}`,
    schema: obj({
      business_name: str(),
      greeting: str(),
      languages: arr(str()),
      facts: arr(obj({ topic: str(), answer: str() })),
      booking_instructions: str(),
      escalation_contact: str('Phone or email for questions the bot cannot answer'),
      open_questions: arr(str()),
    }),
  });
  writeFile(join(SITES_DIR, slug), 'chatbot.json', JSON.stringify(kb, null, 2));

  if (!html.includes('/widget/chatbot.js')) {
    const tag = `<script src="/widget/chatbot.js" data-site="${slug}" defer></script>`;
    writeFile(join(SITES_DIR, slug), 'index.html', /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${tag}\n</body>`) : html + tag);
  }

  // Test with real questions; the answers are part of the output.
  const questions = ['What are your opening hours?', 'Where are you located?', 'Can I book a table for 2 people tomorrow at 19:00?'];
  const tests = [];
  for (const q of questions) {
    try {
      const { reply } = await answerVisitor(slug, [], q);
      tests.push({ q, a: reply });
    } catch (err) {
      tests.push({ q, a: `ERROR: ${err.message}` });
    }
  }
  const failed = tests.filter((t) => t.a.startsWith('ERROR')).length;
  const report = [
    `Facts loaded: ${kb.facts.length}`,
    `Open questions for the owner: ${kb.open_questions.length ? kb.open_questions.join('; ') : 'none'}`,
    '',
    ...tests.map((t) => `Q: ${t.q}\nA: ${t.a}`),
  ].join('\n');

  addOutput({
    task_id: task.task_id,
    agent: 'Rita',
    kind: 'chatbot',
    title: `Chatbot: ${kb.business_name}`,
    body: report,
    path: `/sites/${slug}/`,
    client_slug: slug,
    status: 'draft',
  });
  if (failed === tests.length) throw new BlockedError('The chatbot test failed on every question. See the chatbot output for errors.');
  return {
    summary: `Chatbot live on the demo page with ${kb.facts.length} facts; ${tests.length - failed}/${tests.length} test questions answered. ${kb.open_questions.length} open question(s) for the owner.`,
    outputLink: `/sites/${slug}/`,
  };
}
