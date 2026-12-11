process.env.DATABASE_PATH = ':memory:';
process.env.DEMO_MODE = 'off';
process.env.LEDGER_SYNC = 'off';
process.env.AI_PROVIDER = 'groq';
process.env.GROQ_API_KEY = 'test-only';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { EMPLOYEES } = await import('../src/config/employees.js');
const { kitFor, asEmployee, withoutKit } = await import('../src/employees/kit.js');
const ai = await import('../src/ai/index.js');

test('every employee has the kit it claims, with a receipt, role areas and agency rules', () => {
  for (const e of EMPLOYEES) {
    const k = kitFor(e.id);
    assert.equal(k?.slug, e.kit, e.name);
    assert.ok(k.version && k.owns.length >= 3 && k.corrections.length >= 1, e.name);
  }
  assert.equal(kitFor('../src'), null);
});

test('AI calls carry the working employee\'s kit, and only that one', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (u, o) => {
    seen.push(JSON.parse(o.body).messages[0].content);
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"a":"b"}' } }] }));
  });
  const call = () => ai.generateJson({ system: 'base', prompt: 'p', schema: ai.obj({ a: ai.str() }) });
  await Promise.all([asEmployee('liva', call), asEmployee('oskars', call)]);
  await asEmployee('rita', () => withoutKit(call));
  assert.ok(seen.some((s) => s.includes('social-media-employee') && !s.includes('seo-employee')));
  assert.ok(seen.some((s) => s.includes('seo-employee')));
  assert.equal(seen.at(-1), 'base');
});
