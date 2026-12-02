// Groq's free API (OpenAI-style). Used when the agency is hosted, where a local model can't run.
// Requests run one at a time and wait when the free per-minute limit is reached.

const URL_ = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

export const groqAvailable = () => Boolean(process.env.GROQ_API_KEY);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function call(body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(URL_, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({ model: GROQ_MODEL, temperature: 0.4, ...body }),
      signal: AbortSignal.timeout(90000),
    });
    if (res.ok) {
      const choice = (await res.json()).choices?.[0];
      if (choice?.finish_reason === 'length') throw new Error('The AI ran out of room before finishing. Try a shorter task.');
      return choice?.message ?? {};
    }
    const wait = Number(res.headers.get('retry-after')) || 5;
    const detail = (await res.text()).slice(0, 300);
    if (res.status === 401) throw new Error('Groq refused the API key. Check GROQ_API_KEY.');
    if (res.status === 429 && wait > 90) throw new Error(`The free daily AI limit is used up. It frees again in about ${Math.ceil(wait / 60)} min; press Retry then.`);
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await sleep((wait + 1) * 1000);
      continue;
    }
    throw new Error(`Groq HTTP ${res.status}: ${detail}`);
  }
}
const ask = (body) => serial(() => call(body));

// Roughly 3 characters a token; keeps the question plus the answer's room under the free plan's 8000.
const room = (...parts) => Math.max(3000, Math.min(6000, 7800 - Math.ceil(parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join('').length / 3)));

export async function groqJson({ system, prompt, schema }) {
  const msg = await ask({
    messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
    response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
    // As much room as the free plan allows: it counts the question plus this limit against 8000 tokens a minute.
    max_completion_tokens: room(system, prompt, schema),
  });
  return JSON.parse(msg.content);
}

export async function groqText({ system, prompt }) {
  const msg = await ask({ messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], max_completion_tokens: 3500 });
  return (msg.content || '').trim();
}

export async function groqToolChat({ system, messages, tools, runTool, maxTurns = 6 }) {
  const convo = [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role, content: m.content }))];
  const defs = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  for (let i = 0; i < maxTurns; i++) {
    const msg = await ask({ messages: convo, tools: defs, temperature: 0, max_completion_tokens: 1500 });
    if (!msg.tool_calls?.length) return (msg.content || '').trim();
    convo.push({ role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls });
    for (const c of msg.tool_calls) {
      let args = {};
      try { args = JSON.parse(c.function.arguments || '{}') ?? {}; } catch { /* bad arguments: run with none */ }
      convo.push({ role: 'tool', tool_call_id: c.id, content: runTool(c.function.name, args) });
    }
  }
  return '';
}
