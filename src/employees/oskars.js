// Oskars, Site Care Auditor: checks websites (status, speed, basics, broken links) and writes a fix list.
// Works without AI; with the AI model he adds a short plain-language summary.

import { join } from 'node:path';
import { aiAvailable, arr, generateJson, obj, str } from '../ai/index.js';
import { db } from '../db/index.js';
import { addOutput } from '../db/records.js';
import { BlockedError } from '../workflow/errors.js';
import { isCheckBatch, checkDemos } from './crew.js';
import { FILES_DIR, writeFile } from './common.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const UA = { 'User-Agent': 'OpenSignStudio-SiteCare/0.1' };

function baseUrl() {
  return (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
}

function targetsFor(task) {
  const text = `${task.title}\n${task.description || ''}`;
  const urls = [...new Set(text.match(/https?:\/\/[^\s)"'<>]+/g) || [])];
  if (urls.length) return urls;
  // No URL given: audit every client site the Boss has approved or published.
  return db
    .prepare("SELECT DISTINCT path FROM outputs WHERE kind = 'site' AND status IN ('approved','published') AND path IS NOT NULL")
    .all()
    .map((r) => baseUrl() + r.path);
}

async function timedFetch(url, method = 'GET') {
  const t0 = performance.now();
  const res = await fetch(url, { method, headers: UA, redirect: 'follow', signal: AbortSignal.timeout(15000) });
  const body = method === 'GET' ? await res.text() : '';
  return { res, body, ms: Math.round(performance.now() - t0) };
}

async function checkLink(url) {
  try {
    let r = await fetch(url, { method: 'HEAD', headers: UA, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    if (r.status === 405 || r.status === 403) r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    return r.status;
  } catch {
    return 0;
  }
}

export async function auditUrl(url) {
  const issues = [];
  const good = [];
  let page;
  try {
    page = await timedFetch(url);
  } catch (err) {
    return { url, ok: false, status: 0, ms: null, issues: [`Site did not respond: ${err.message}`], good: [], brokenLinks: [] };
  }
  const { res, body, ms } = page;
  const html = body;
  const finalUrl = res.url || url;
  if (res.status >= 400) issues.push(`Page returns HTTP ${res.status}`);
  else good.push(`Page loads (HTTP ${res.status})`);
  if (ms > 3000) issues.push(`Slow first response: ${ms} ms`);
  else good.push(`Response time ${ms} ms`);
  if (!finalUrl.startsWith('https://') && !/localhost|127\.0\.0\.1/.test(finalUrl)) issues.push('Not served over HTTPS');
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim();
  title ? good.push(`Title: "${title.slice(0, 80)}"`) : issues.push('No <title>');
  /<meta\b[^>]*\bname=["']?description\b/i.test(html) ? good.push('Has a meta description') : issues.push('No meta description (search engines show random text)');
  /<meta\b[^>]*\bname=["']?viewport\b/i.test(html) ? good.push('Mobile viewport set') : issues.push('No mobile viewport tag');
  const imgs = html.match(/<img\b[^>]*>/gi) || [];
  const noAlt = imgs.filter((i) => !/\balt=(["'])[^"']+\1|\balt=[^\s"'>]+/i.test(i)).length;
  if (noAlt) issues.push(`${noAlt} of ${imgs.length} images have no alt text`);
  /(opening hours|hours|darba laiks|часы работы|open (daily|from))/i.test(html) ? good.push('Opening hours mentioned') : issues.push('No opening hours found on the page');
  /<form\b/i.test(html) ? good.push('Has a form (booking or contact)') : issues.push('No booking or contact form');
  /href=["']?(tel:|mailto:)/i.test(html) ? good.push('Clickable phone or email') : issues.push('No clickable phone number or email');
  const placeholders = (html.match(/\[[^\]]*confirm with owner[^\]]*\]/gi) || []).length;
  if (placeholders) issues.push(`${placeholders} placeholder(s) still waiting for the owner's real content`);

  const links = [...new Set([...html.matchAll(/href=["']?(https?:\/\/[^"'\s>#]+)/gi)].map((m) => m[1]))].slice(0, 25);
  const statuses = await Promise.all(links.map(async (l) => [l, await checkLink(l)]));
  const brokenLinks = statuses.filter(([, s]) => s === 0 || s >= 400).map(([l, s]) => `${l} (${s || 'no response'})`);
  if (brokenLinks.length) issues.push(`${brokenLinks.length} broken link(s)`);
  else if (links.length) good.push(`All ${links.length} outgoing links work`);

  return { url, ok: res.status < 400, status: res.status, ms, issues, good, brokenLinks };
}

export async function runOskars(task) {
  if (isCheckBatch(task)) return checkDemos(task);
  const targets = targetsFor(task);
  if (!targets.length) {
    throw new BlockedError('No site to audit. Put a URL in the task description, or approve a client site first.');
  }
  const results = [];
  for (const url of targets.slice(0, 10)) results.push(await auditUrl(url));

  let summary = null;
  if (aiAvailable()) {
    try {
      summary = await generateJson({
        system: 'You are Oskars, site care auditor at OpenSign AI. Explain audit results to a busy small-business owner in plain words. Only use the findings given.',
        prompt: JSON.stringify(results),
        schema: obj({ summary: str(), fixes: arr(obj({ priority: { type: 'string', enum: ['High', 'Medium', 'Low'] }, fix: str() })) }),
        effort: 'low',
        maxTokens: 4000,
      });
    } catch {
      summary = null; // The rule-based report still stands.
    }
  }

  const totalIssues = results.reduce((n, r) => n + r.issues.length, 0);
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Site audit ${esc(task.task_id)}</title>
<style>body{font-family:system-ui,sans-serif;margin:32px;max-width:860px;color:#1f2328}li{margin:3px 0}.bad{color:#cf222e}.good{color:#1a7f37}section{border:1px solid #d8dee4;border-radius:8px;padding:12px 16px;margin:12px 0}</style></head><body>
<h1>Site audit</h1><p>By Oskars, OpenSign AI, task ${esc(task.task_id)}. ${results.length} site(s), ${totalIssues} issue(s).</p>
${summary ? `<h2>Summary</h2><p>${esc(summary.summary)}</p><h2>Fix list</h2><ol>${summary.fixes.map((f) => `<li><b>${esc(f.priority)}</b>: ${esc(f.fix)}</li>`).join('')}</ol>` : ''}
${results.map((r) => `<section><h2>${esc(r.url)}</h2><p>HTTP ${r.status || 'no response'}${r.ms != null ? `, ${r.ms} ms` : ''}</p>
<h3>Needs work (${r.issues.length})</h3><ul>${r.issues.map((i) => `<li class="bad">${esc(i)}</li>`).join('') || '<li>Nothing found</li>'}</ul>
${r.brokenLinks.length ? `<h3>Broken links</h3><ul>${r.brokenLinks.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
<h3>Working</h3><ul>${r.good.map((g) => `<li class="good">${esc(g)}</li>`).join('')}</ul></section>`).join('')}
</body></html>`;
  writeFile(join(FILES_DIR, 'audits'), `${task.task_id}.html`, html);
  const link = `/files/audits/${task.task_id}.html`;
  addOutput({
    task_id: task.task_id,
    agent: 'Oskars',
    kind: 'audit',
    title: `Audit of ${results.length} site(s)`,
    body: results.map((r) => `${r.url}: ${r.issues.length} issue(s)${r.issues.length ? ' - ' + r.issues.join('; ') : ''}`).join('\n'),
    path: link,
    status: 'approved',
  });
  return { summary: `Audited ${results.length} site(s): ${totalIssues} issue(s) found.`, outputLink: link };
}
