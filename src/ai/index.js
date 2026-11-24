// Which AI the employees and the chat use. AI_PROVIDER in .env:
//   ollama    (default) free local model on this PC, see src/ai/ollama.js
//   groq      Groq's free online API (for hosting), see src/ai/groq.js
//   anthropic Claude API (paid), see src/ai/claude.js
//   none      no AI; AI tasks are marked Blocked

import * as claude from './claude.js';
import * as ollama from './ollama.js';
import * as groq from './groq.js';
import { currentKitInstructions } from '../employees/kit.js';

export const PROVIDER = (process.env.AI_PROVIDER || 'ollama').toLowerCase();
export const MODEL = PROVIDER === 'anthropic' ? claude.MODEL : PROVIDER === 'ollama' ? `${ollama.OLLAMA_MODEL} (Ollama, local)` : PROVIDER === 'groq' ? `${groq.GROQ_MODEL} (Groq)` : 'none';

export class AiUnavailableError extends Error {}

export function aiAvailable() {
  if (PROVIDER === 'anthropic') return claude.aiAvailable();
  if (PROVIDER === 'ollama') return ollama.ollamaAvailable();
  if (PROVIDER === 'groq') return groq.groqAvailable();
  return false;
}

/** Why AI is off, in words for the Boss. */
export function aiProblem() {
  if (aiAvailable()) return null;
  if (PROVIDER === 'anthropic') return 'No Claude API key: set ANTHROPIC_API_KEY in .env.';
  if (PROVIDER === 'ollama') return ollama.ollamaError();
  if (PROVIDER === 'groq') return 'No Groq key: set GROQ_API_KEY.';
  return 'AI is switched off (AI_PROVIDER=none).';
}

/** Re-check the AI service (Ollama may have been started or stopped). */
export async function refreshAiStatus() {
  if (PROVIDER === 'ollama') await ollama.refreshOllama();
  return aiAvailable();
}

function ensure() {
  if (!aiAvailable()) throw new AiUnavailableError(aiProblem());
}

const withKit = (o) => ({ ...o, system: (o.system || '') + currentKitInstructions() });

/** JSON answer matching a JSON Schema. */
export async function generateJson(input) {
  ensure();
  const opts = withKit(input);
  return PROVIDER === 'anthropic' ? claude.generateJson(opts) : PROVIDER === 'groq' ? groq.groqJson(opts) : ollama.ollamaJson(opts);
}

/** Plain text answer. */
export async function generateText(input) {
  ensure();
  const opts = withKit(input);
  return PROVIDER === 'anthropic' ? claude.generateText(opts) : PROVIDER === 'groq' ? groq.groqText(opts) : ollama.ollamaText(opts);
}

/** Tool-using chat loop; returns the final reply text. */
export async function toolChat(opts) {
  ensure();
  return PROVIDER === 'anthropic' ? claude.toolChat(opts) : PROVIDER === 'groq' ? groq.groqToolChat(opts) : ollama.ollamaToolChat(opts);
}

export { obj, str, arr } from './claude.js';
