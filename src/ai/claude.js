// Thin wrapper around the Anthropic SDK used by every employee and by the chat.
// Model is configurable with CLAUDE_MODEL (default claude-opus-5-5).

import Anthropic from '@anthropic-ai/sdk';

export const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

// Models that accept the server-side refusal fallback (`fallbacks: "default"`).
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-2', 'claude-fable-5-1', 'claude-sonnet-5-5']);

export class AiUnavailableError extends Error {}

export function aiAvailable() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

let client;
function getClient() {
  if (!aiAvailable()) {
    throw new AiUnavailableError('No Claude API key: set ANTHROPIC_API_KEY in .env to let the AI employees work.');
  }
  if (!client) client = new Anthropic();
  return client;
}

/**
 * One Messages API call. Accepts the usual create() params; fills in model, max_tokens and effort.
 * Uses the refusal fallback on models that support it.
 */
export async function createMessage(params) {
  const { effort = 'medium', output_config = {}, ...rest } = params;
  const body = {
    model: MODEL,
    max_tokens: 16000,
    ...rest,
    output_config: { effort, ...output_config },
  };
  const c = getClient();
  const res = FALLBACK_MODELS.has(MODEL)
    ? await c.beta.messages.create({ ...body, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
    : await c.messages.create(body);
  if (res.stop_reason === 'refusal') {
    const why = res.stop_details?.explanation || res.stop_details?.category || 'no detail';
    throw new Error(`Claude declined this request (${why}).`);
  }
  return res;
}

export function textOf(res) {
  return res.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}

/**
 * Ask for JSON that matches a JSON Schema (structured outputs). Returns the parsed object.
 * Schemas must use additionalProperties:false and list every property in `required`.
 */
export async function generateJson({ system, prompt, schema, effort = 'medium', maxTokens = 16000 }) {
  const res = await createMessage({
    system,
    max_tokens: maxTokens,
    effort,
    output_config: { format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  });
  if (res.stop_reason === 'max_tokens') throw new Error('Claude ran out of room before finishing the answer.');
  return JSON.parse(textOf(res));
}

/** Plain text answer. */
export async function generateText({ system, prompt, effort = 'medium', maxTokens = 32000 }) {
  // Long outputs (a full HTML page) stream so the HTTP request can't time out.
  const c = getClient();
  const body = {
    model: MODEL,
    max_tokens: maxTokens,
    system,
    output_config: { effort },
    messages: [{ role: 'user', content: prompt }],
  };
  const stream = FALLBACK_MODELS.has(MODEL)
    ? c.beta.messages.stream({ ...body, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
    : c.messages.stream(body);
  const res = await stream.finalMessage();
  if (res.stop_reason === 'refusal') throw new Error('Claude declined this request.');
  if (res.stop_reason === 'max_tokens') throw new Error('Claude ran out of room before finishing the answer.');
  return textOf(res);
}

/**
 * Tool-using chat loop. `tools` are { name, description, input_schema }; runTool(name, input) returns a string.
 * Returns the final reply text.
 */
export async function toolChat({ system, messages, tools, runTool, maxTurns = 8 }) {
  const convo = messages.map((m) => ({ role: m.role, content: m.content }));
  for (let i = 0; i < maxTurns; i++) {
    const res = await createMessage({ system, tools, messages: convo, effort: 'medium' });
    const calls = res.content.filter((b) => b.type === 'tool_use');
    if (res.stop_reason !== 'tool_use' || !calls.length) return textOf(res);
    convo.push({ role: 'assistant', content: res.content });
    convo.push({
      role: 'user',
      content: calls.map((c) => ({ type: 'tool_result', tool_use_id: c.id, content: runTool(c.name, c.input || {}) })),
    });
  }
  return '';
}

/** Small helper: JSON Schema object with every property required and no extras. */
export function obj(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
export const str = (description) => ({ type: 'string', ...(description ? { description } : {}) });
export const arr = (items) => ({ type: 'array', items });
