// Local AI through Ollama (free, runs on this PC). https://ollama.com
// One request at a time, because a small GPU can't hold several model contexts at once.

const BASE = (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, '');
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen3.5:4b';
const NUM_CTX = Number(process.env.OLLAMA_NUM_CTX) || 12288;

let available = false;
let lastError = 'Not checked yet';

/** Checks that Ollama runs and has the model. Updates the cached flag aiAvailable() reads. */
export async function refreshOllama() {
  try {
    const res = await fetch(`${BASE}/api/tags`, { signal: AbortSignal.timeout(4000) });
    const { models = [] } = await res.json();
    const names = models.map((m) => m.name);
    available = names.includes(OLLAMA_MODEL) || names.includes(`${OLLAMA_MODEL}:latest`);
    lastError = available ? null : `Model ${OLLAMA_MODEL} is not pulled. Run: ollama pull ${OLLAMA_MODEL}`;
  } catch (err) {
    available = false;
    lastError = `Ollama is not running at ${BASE} (${err.message}). Start the Ollama app.`;
  }
  return available;
}

export const ollamaAvailable = () => available;
export const ollamaError = () => lastError;

// Simple queue so requests run one after another.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/**
 * POST /api/chat with streaming (so long answers never hit an HTTP timeout).
 * Returns the final assistant message { role, content, tool_calls? }.
 */
async function chatRaw(body) {
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: true,
      think: false,
      keep_alive: '30m',
      ...body,
      options: { num_ctx: NUM_CTX, temperature: 0.4, ...(body.options || {}) },
    }),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);

  let content = '';
  let toolCalls = [];
  let doneReason = null;
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.error) throw new Error(`Ollama: ${msg.error}`);
      if (msg.message?.content) content += msg.message.content;
      if (msg.message?.tool_calls?.length) toolCalls = toolCalls.concat(msg.message.tool_calls);
      if (msg.done) doneReason = msg.done_reason;
    }
  }
  if (doneReason === 'length') throw new Error('The local model ran out of room before finishing. Try a shorter task or raise OLLAMA_NUM_CTX.');
  return { role: 'assistant', content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) };
}

const chat = (body) => serial(() => chatRaw(body));

function stripThink(text) {
  return text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

export async function ollamaJson({ system, prompt, schema }) {
  const messages = [
    { role: 'system', content: `${system}\nAnswer with JSON only, matching the requested schema.` },
    { role: 'user', content: prompt },
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    const msg = await chat({ messages, format: schema });
    try {
      return JSON.parse(stripThink(msg.content));
    } catch {
      // Small models sometimes stop mid-JSON; one retry usually fixes it.
    }
  }
  throw new Error('The local model did not return valid JSON. Press Retry.');
}

export async function ollamaText({ system, prompt }) {
  const msg = await chat({ messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] });
  return stripThink(msg.content);
}

/**
 * Tool-using chat. `tools` are { name, description, input_schema } objects.
 * runTool(name, input) returns a string. Returns the final text reply.
 */
export async function ollamaToolChat({ system, messages, tools, runTool, maxTurns = 6 }) {
  const convo = [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role, content: m.content }))];
  const defs = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  for (let i = 0; i < maxTurns; i++) {
    const msg = await chat({ messages: convo, tools: defs });
    if (!msg.tool_calls?.length) return stripThink(msg.content);
    convo.push(msg);
    for (const call of msg.tool_calls) {
      const name = call.function?.name;
      let args = call.function?.arguments ?? {};
      if (typeof args === 'string') {
        try {
          args = JSON.parse(args);
        } catch {
          args = {};
        }
      }
      convo.push({ role: 'tool', tool_name: name, content: runTool(name, args) });
    }
  }
  return '';
}
