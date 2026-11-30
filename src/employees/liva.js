// Liva, Brand Designer: palette, fonts and two logo concepts (SVG) for a client.
// Output is a draft; when the Boss approves it, Arturs gets the build task (see workflow/approvals.js).

import { join } from 'node:path';
import { arr, generateJson, obj, str } from '../ai/index.js';
import { addOutput } from '../db/records.js';
import { BlockedError } from '../workflow/errors.js';
import { isLookBatch, chooseLooks } from './crew.js';
import { AGENCY_CONTEXT, FILES_DIR, clientSlugFromText, requireAi, slugify, taskContext, writeFile } from './common.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function cleanSvg(svg) {
  const s = String(svg || '').trim();
  if (!/^<svg[\s>]/i.test(s) || /<script|on\w+=|javascript:/i.test(s)) return null;
  return s;
}

export async function runLiva(task) {
  if (isLookBatch(task)) return chooseLooks(task);
  requireAi('Liva');
  const ctx = taskContext(task);
  if (ctx.text.trim().length < 40) {
    throw new BlockedError('Not enough information about the client. Add the business name, type and style wishes to the description.');
  }

  const kit = await generateJson({
    system: `You are Liva, brand designer at OpenSign AI.\n${AGENCY_CONTEXT}\nDesign simple, readable brands that suit a small local business. Colours must have enough contrast for text. Fonts must be on Google Fonts. Each logo is a self-contained SVG (viewBox 0 0 240 120, no scripts, no external images, text in a web-safe or the chosen font).`,
    prompt: `Make a brand kit from this information:\n${ctx.text}`,
    schema: obj({
      business_name: str(),
      palette: arr(obj({ name: str(), hex: str('#RRGGBB'), use: str('What it is for') })),
      heading_font: str(),
      body_font: str(),
      logo_concepts: arr(obj({ name: str(), idea: str(), svg: str() })),
      tone_of_voice: str(),
      layout_notes: str(),
    }),
    effort: 'high',
  });

  const slug = ctx.clientSlug || clientSlugFromText(ctx.text) || slugify(kit.business_name);
  const dir = join(FILES_DIR, 'brand', slug);
  const logos = kit.logo_concepts
    .map((l, i) => ({ ...l, svg: cleanSvg(l.svg), file: `logo-${i + 1}.svg` }))
    .filter((l) => l.svg);
  logos.forEach((l) => writeFile(dir, l.file, l.svg));
  writeFile(dir, 'kit.json', JSON.stringify(kit, null, 2));
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Brand kit: ${esc(kit.business_name)}</title>
<style>body{font-family:system-ui,sans-serif;margin:32px;color:#1f2328}h1{margin:0 0 4px}.sw{display:inline-block;width:150px;margin:0 12px 12px 0;vertical-align:top}.sw div{height:70px;border-radius:8px;border:1px solid #ddd}.logo{display:inline-block;border:1px solid #ddd;border-radius:8px;padding:12px;margin:0 12px 12px 0;width:280px;vertical-align:top}.logo img{width:240px;height:120px}small{color:#59636e}</style></head><body>
<h1>${esc(kit.business_name)}</h1><small>Brand kit by Liva, OpenSign AI (task ${esc(task.task_id)})</small>
<h2>Colours</h2>${kit.palette.map((p) => `<div class="sw"><div style="background:${esc(p.hex)}"></div><b>${esc(p.name)}</b> ${esc(p.hex)}<br><small>${esc(p.use)}</small></div>`).join('')}
<h2>Fonts</h2><p>Headings: <b>${esc(kit.heading_font)}</b> &middot; Body: <b>${esc(kit.body_font)}</b></p>
<h2>Logo concepts</h2>${logos.map((l) => `<div class="logo"><img src="${l.file}" alt="${esc(l.name)}"><br><b>${esc(l.name)}</b><br><small>${esc(l.idea)}</small></div>`).join('')}
<h2>Tone of voice</h2><p>${esc(kit.tone_of_voice)}</p><h2>Layout notes</h2><p>${esc(kit.layout_notes)}</p></body></html>`;
  writeFile(dir, 'index.html', html);

  const link = `/files/brand/${slug}/index.html`;
  addOutput({
    task_id: task.task_id,
    agent: 'Liva',
    kind: 'brand_kit',
    title: `Brand kit: ${kit.business_name}`,
    body: JSON.stringify({ palette: kit.palette, heading_font: kit.heading_font, body_font: kit.body_font, tone_of_voice: kit.tone_of_voice, layout_notes: kit.layout_notes, logos: logos.map((l) => `/files/brand/${slug}/${l.file}`) }, null, 2),
    path: link,
    client_slug: slug,
    status: 'draft',
  });
  return {
    summary: `Brand kit for ${kit.business_name}: ${kit.palette.length} colours, ${logos.length} logo concepts. Waiting for Boss approval; approving it sends the build to Arturs.`,
    outputLink: link,
  };
}
