// Arturs, Web Builder: a landing page with a working booking form, served at /sites/<slug>/.
// The AI model writes the content; the template below turns it into the page, so every page works.
// The page is a demo (draft) until the Boss approves it; approving sends the chatbot task to Rita.

import { join } from 'node:path';
import { arr, generateJson, obj, str } from '../ai/index.js';
import { db } from '../db/index.js';
import { addOutput, getLead, getOutput } from '../db/records.js';
import { BlockedError } from '../workflow/errors.js';
import { PROSPECT } from '../workflow/packages.js';
import { buildProspectSites, isSiteBatch } from './prospects.js';
import { buildCinematicSite, writeSite } from './sitebuild.js';
import { buildWorkspace, isWorkspaceBuild } from '../workflow/workspaces.js';
import { AGENCY_CONTEXT, SITES_DIR, clientSlugFromText, latestClientOutput, outreachLanguage, requireAi, slugify, taskContext, writeFile } from './common.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hex = (c, fallback) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : fallback);
const font = (f, fallback) => (/^[a-z0-9 ]{2,40}$/i.test(f || '') ? f : fallback);

function luminance(c) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const inkOn = (c) => (luminance(c) > 0.3 ? '#1b1b1b' : '#ffffff');

// Fixed page words, so a small model can't mislabel the form.
const keys = ['about', 'offer', 'hours', 'find_us', 'book', 'name', 'contact', 'when', 'party_size', 'message', 'send', 'thanks', 'failed'];
const words = (...list) => Object.fromEntries(keys.map((k, i) => [k, list[i]]));
const LABELS = {
  en: words('About us', 'What we offer', 'Opening hours', 'Find us', 'Book', 'Your name', 'Phone or email', 'Date and time', 'Number of people', 'Message', 'Send request', 'Thank you. We will contact you to confirm.', 'Sorry, that did not send. Please try again.'),
  lv: words('Par mums', 'Piedāvājums', 'Darba laiks', 'Kā mūs atrast', 'Rezervēt', 'Jūsu vārds', 'Tālrunis vai e-pasts', 'Datums un laiks', 'Cilvēku skaits', 'Ziņa', 'Nosūtīt', 'Paldies! Mēs ar jums sazināsimies, lai apstiprinātu.', 'Neizdevās nosūtīt. Lūdzu, mēģiniet vēlreiz.'),
  ru: words('О нас', 'Что мы предлагаем', 'Часы работы', 'Как нас найти', 'Забронировать', 'Ваше имя', 'Телефон или эл. почта', 'Дата и время', 'Количество человек', 'Сообщение', 'Отправить', 'Спасибо! Мы свяжемся с вами для подтверждения.', 'Не удалось отправить. Попробуйте ещё раз.'),
};

/** In a demo the owner did not ask for: says so on the page, and the form sends nothing. */
const DEMO = {
  en: ['Demo made by OpenSign AI. This is not the official website of', 'Example content, to be replaced with your own.', 'This is a demo, so nothing was sent. On the real site this request would reach you.', 'Choose a time', 'Closed that day', 'Date', 'Time'],
  lv: ['OpenSign AI izveidota demonstrācija. Šī nav oficiālā mājaslapa:', 'Parauga saturs, ko aizstāsim ar jūsu saturu.', 'Šī ir demonstrācija, tāpēc nekas netika nosūtīts. Īstajā lapā pieprasījums nonāktu pie jums.', 'Izvēlieties laiku', 'Šajā dienā slēgts', 'Datums', 'Laiks'],
  ru: ['Демонстрация от OpenSign AI. Это не официальный сайт:', 'Пример содержания, который мы заменим вашим.', 'Это демонстрация, ничего не отправлено. На настоящем сайте запрос пришёл бы вам.', 'Выберите время', 'В этот день закрыто', 'Дата', 'Время'],
};

export function renderSite(slug, page, kit = {}, { chatbot = false } = {}) {
  const colours = (kit.palette || []).map((p) => hex(p.hex, null)).filter(Boolean);
  const theme = page.theme || {};
  const main = hex(theme.main, null) || colours[0] || '#2f4858';
  const dark = hex(theme.dark, null) || [...colours].sort((a, b) => luminance(a) - luminance(b))[0] || '#1b2a33';
  const head = font(theme.heading_font || kit.heading_font, 'Georgia');
  const body = font(theme.body_font || kit.body_font, 'Arial');
  const fonts = [head, body].map((f) => 'family=' + f.replace(/ /g, '+')).join('&');
  const lang = LABELS[page.lang] ? page.lang : 'en';
  const l = LABELS[lang];
  const d = DEMO[lang];
  const spec = Array.isArray(page.hours_spec) && page.hours_spec.length === 7 ? page.hours_spec : null;
  const place = page.lat && page.lon ? `${Number(page.lat)},${Number(page.lon)}` : page.address;
  const tel = String(page.phone || '').replace(/[^+\d]/g, '');
  const field = (name, label, type = 'text', req = false) => `<label>${esc(label)}<input name="${name}" type="${type}"${req ? ' required' : ''}></label>`;
  return `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.business_name)}</title><meta name="description" content="${esc(page.tagline)}">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${esc(fonts)}&display=swap">
<style>
*{box-sizing:border-box}body{margin:0;font:17px/1.6 "${body}",Arial,sans-serif;color:#222;background:#fff}
h1,h2,h3{font-family:"${head}",Georgia,serif;line-height:1.2;margin:0 0 .5em}
header{background:${dark};color:${inkOn(dark)};padding:96px 24px;text-align:center}header h1{font-size:clamp(2rem,6vw,3.6rem)}
.btn{display:inline-block;border:0;border-radius:8px;padding:13px 26px;background:${main};color:${inkOn(main)};font:inherit;font-weight:700;text-decoration:none;cursor:pointer}
section{max-width:960px;margin:0 auto;padding:56px 24px}section+section{border-top:1px solid #eee}
.items{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px}.items div{border:1px solid #e6e6e6;border-radius:10px;padding:18px}.price{font-weight:700}
label{display:block;margin:12px 0;font-weight:600}input,textarea{display:block;width:100%;padding:11px;margin-top:4px;border:1px solid #bbb;border-radius:8px;font:inherit}
.demo{background:#fff4d6;color:#5b4300;text-align:center;padding:9px 16px;font-size:14px}.note{color:#666;font-size:14px}.row{display:grid;grid-template-columns:1fr 1fr;gap:14px}select{display:block;width:100%;padding:11px;margin-top:4px;border:1px solid #bbb;border-radius:8px;font:inherit;background:#fff}
footer{background:#f4f4f4;text-align:center;padding:28px;font-size:14px}
</style></head><body>
${page.demo ? `<div class="demo">${esc(d[0])} ${esc(page.business_name)}.</div>\n` : ''}<header><h1>${esc(page.business_name)}</h1><p>${esc(page.tagline)}</p><p><a class="btn" href="#book">${esc(l.book)}</a></p></header>
<section><h2>${esc(l.about)}</h2><p>${esc(page.about)}</p></section>
<section><h2>${esc(l.offer)}</h2>${page.demo ? `<p class="note">${esc(d[1])}</p>` : ''}<div class="items">${page.items.map((i) => `<div><h3>${esc(i.name)}</h3><p>${esc(i.description)}</p>${i.price ? `<p class="price">${esc(i.price)}</p>` : ''}</div>`).join('')}</div></section>
<section><h2>${esc(l.hours)}</h2><p>${page.hours.map(esc).join('<br>')}</p></section>
<section><h2>${esc(l.find_us)}</h2><p>${esc(page.address)}</p><p><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(place)}">Google Maps</a> &middot; <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(place)}">OpenStreetMap</a></p>
<p>${tel.length > 5 ? `<a href="tel:${tel}">${esc(page.phone)}</a><br>` : ''}${/^[^@\s]+@[^@\s]+$/.test(page.email) ? `<a href="mailto:${esc(page.email)}">${esc(page.email)}</a>` : ''}</p></section>
<section id="book"><h2>${esc(l.book)}</h2><form id="os-booking-form">
${field('name', l.name, 'text', true)}${field('contact', l.contact, 'text', true)}${spec ? `<div class="row"><label>${esc(d[5])}<input id="os-date" type="date" required></label><label>${esc(d[6])}<select id="os-time" required><option value="">${esc(d[3])}</option></select></label></div><input type="hidden" name="when">` : field('when', l.when, 'text', true)}${field('party_size', l.party_size)}
<label>${esc(l.message)}<textarea name="message" rows="3"></textarea></label><button class="btn">${esc(l.send)}</button><p id="os-note" role="status"></p></form></section>
<footer>${esc(page.business_name)} &middot; demo by OpenSign AI</footer>
<script>
document.getElementById('os-booking-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const note = document.getElementById('os-note');
  ${page.demo ? `note.textContent = ${js(d[2])}; return;` : ''}
  ${spec ? "e.target.when.value = document.getElementById('os-date').value + ' ' + document.getElementById('os-time').value;" : ''}
  try {
    const r = await fetch('/api/public/booking/${slug}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
    if (!r.ok) throw new Error();
    e.target.reset();
    note.textContent = note.dataset.ok;
  } catch { note.textContent = note.dataset.fail; }
});
const note = document.getElementById('os-note'); note.dataset.ok = ${js(l.thanks)}; note.dataset.fail = ${js(l.failed)};
${spec ? `// Times inside the opening hours, half an hour apart.
const week = ${js(spec)}, dateEl = document.getElementById('os-date'), timeEl = document.getElementById('os-time');
const pad = (x) => String(x).padStart(2, '0'), now = new Date(), today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
dateEl.min = today;
dateEl.addEventListener('change', () => {
  const [y, m, day] = dateEl.value.split('-').map(Number);
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const list = [];
  for (const [a, b] of week[new Date(y, m - 1, day).getDay()] || []) {
    const end = mins(b) <= mins(a) ? 1440 : mins(b);
    for (let t = mins(a); t < end; t += 30) if (dateEl.value !== today || t > now.getHours() * 60 + now.getMinutes()) list.push(pad(Math.floor(t / 60)) + ':' + pad(t % 60));
  }
  timeEl.replaceChildren(new Option(list.length ? ${js(d[3])} : ${js(d[4])}, ''), ...list.map((t) => new Option(t, t)));
});` : ''}
</script>${chatbot ? `\n<script src="/widget/chatbot.js" data-site="${slug}" defer></script>` : ''}
</body></html>`;
}

export async function runArturs(task) {
  requireAi('Arturs');
  if (isSiteBatch(task)) return buildProspectSites(task);
  if (isWorkspaceBuild(task)) return buildWorkspace(task);
  const ctx = taskContext(task);
  const redo = /^Redo: /.test(task.title) ? getOutput(Number(/Original output #(\d+)/.exec(task.description || '')?.[1])) : null;
  const redoSite = redo?.kind === 'site' ? redo : null;
  const slug = redoSite?.client_slug || ctx.clientSlug || clientSlugFromText(ctx.text) || slugify(task.title.replace(/^(build|website|landing page|demo)( for)?/i, ''));
  const brief = latestClientOutput(slug, 'brief');
  const kitOut = latestClientOutput(slug, 'brand_kit');
  if (!brief && ctx.text.trim().length < 60) {
    throw new BlockedError('No requirements brief for this client yet. Add details (business name, type, address, what they want) or run Janis first.');
  }
  const previous = redoSite || (/^change the demo site/i.test(task.title) ? latestClientOutput(slug, 'site') : null);
  let old = {};
  try { old = JSON.parse(previous?.body || '{}'); } catch { /* an old kind of page */ }

  // A business we know (found by Andris, or the client of a brief) gets the cinematic website.
  const knownLead = getLead(previous?.lead_id ?? task.lead_id ?? brief?.lead_id ?? db.prepare('SELECT lead_id FROM outputs WHERE client_slug = ? AND lead_id IS NOT NULL ORDER BY id DESC LIMIT 1').get(slug)?.lead_id);
  if (knownLead && (!previous || old.template === 'cinematic')) {
    const spec = await buildCinematicSite(knownLead, {
      slug: old.slug || slug,
      previous: old.template === 'cinematic' ? old : null,
      demo: old.demo ?? true,
      extra: brief?.body ? `${brief.body}\n${ctx.text}`.slice(0, 5000) : null,
      change: previous ? task.description : null,
    });
    const file = `draft-${task.task_id.toLowerCase()}.html`;
    const link = writeSite(spec, file);
    addOutput({ task_id: task.task_id, agent: 'Arturs', kind: 'site', title: `Demo site: ${knownLead.name}`, body: JSON.stringify(spec, null, 2), path: link, client_slug: spec.slug, lead_id: knownLead.id, platform: brief ? null : PROSPECT, status: 'draft' });
    return { summary: `Built the website for ${knownLead.name} at ${link}${brief ? ' from the requirements brief' : ''}. It waits for your approval.`, outputLink: link };
  }

  const page = await generateJson({
    system: `You are Arturs, web builder at OpenSign AI.\n${AGENCY_CONTEXT}
Write the content of a landing page. Use only facts given. Where a fact is missing (prices, items, hours, phone), write a placeholder in this exact style: [Opening hours - confirm with owner]. Never invent reviews, awards, prices or history. No empty praise or travel-guide phrases.
The page belongs to the client: never mention OpenSign AI, landing pages, chatbots or website checks. Items are only products or services the client sells to customers (for a cafe: coffee, cakes, breakfast); never opening hours, contact details or booking. Language of every text: ${outreachLanguage()}.`,
    prompt: `${previous ? `The current page content, to change only where asked:\n${previous.body}\n\nWhat to change:\n${task.description}\n\n` : ''}Client information:\n${ctx.text.slice(0, 6000)}\n\nRequirements brief:\n${brief?.body || '(none)'}\n\nWrite 3 to 6 items.`,
    schema: obj({
      business_name: str(),
      lang: str('Two-letter code of the page language, for example en'),
      tagline: str('One line'),
      about: str('2 or 3 sentences'),
      items: arr(obj({ name: str(), description: str(), price: str('Empty if unknown') })),
      hours: arr(str('One line of opening hours')),
      address: str(),
      phone: str('Empty if unknown'),
      email: str('Empty if unknown'),
    }),
  });
  if (!page.items?.length || !page.business_name) throw new BlockedError('The page content came back incomplete. Press Retry.');

  let kit = {};
  try { kit = JSON.parse(kitOut?.body || '{}'); } catch { /* no usable kit: default look */ }
  // Saved beside the live page; approving it puts it live (see workflow/approvals.js).
  // A changed page keeps its colours, map point, demo notice and (when the hours stay the same) its bookable times.
  for (const k of ['demo', 'theme', 'lat', 'lon', 'source']) if (old[k] !== undefined) page[k] = old[k];
  if (old.hours_spec && JSON.stringify(old.hours) === JSON.stringify(page.hours)) page.hours_spec = old.hours_spec;
  const leadId = previous?.lead_id ?? task.lead_id ?? (db.prepare('SELECT lead_id FROM outputs WHERE client_slug = ? AND lead_id IS NOT NULL ORDER BY id DESC LIMIT 1').get(slug)?.lead_id ?? null);
  const file = `draft-${task.task_id.toLowerCase()}.html`;
  writeFile(join(SITES_DIR, slug), file, renderSite(slug, page, kit));
  const link = `/sites/${slug}/${file}`;
  addOutput({ task_id: task.task_id, agent: 'Arturs', kind: 'site', title: `Demo site: ${page.business_name}`, body: JSON.stringify(page, null, 2), path: link, client_slug: slug, lead_id: leadId, platform: page.demo ? PROSPECT : null, status: 'draft' });
  return { summary: `Demo page built at ${link}. Waiting for Boss approval before the client sees it; approving it sends the chatbot task to Rita.`, outputLink: link };
}
