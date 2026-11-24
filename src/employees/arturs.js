// Arturs, Web Builder: a landing page with a working booking form, served at /sites/<slug>/.
// The AI model writes the content; the template below turns it into the page, so every page works.
// The page is a demo (draft) until the Boss approves it; approving sends the chatbot task to Rita.

import { join } from 'node:path';
import { arr, generateJson, obj, str } from '../ai/index.js';
import { addOutput } from '../db/records.js';
import { BlockedError } from '../workflow/errors.js';
import { AGENCY_CONTEXT, SITES_DIR, clientSlugFromText, latestClientOutput, outreachLanguage, requireAi, slugify, taskContext, writeFile } from './common.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hex = (c, fallback) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : fallback);
const font = (f, fallback) => (/^[a-z0-9 ]{2,40}$/i.test(f || '') ? f : fallback);

function luminance(c) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const inkOn = (c) => (luminance(c) > 0.3 ? '#1b1b1b' : '#ffffff');

// Fixed page words, so a small model can't mislabel the form.
const keys = ['about', 'offer', 'hours', 'find_us', 'book', 'name', 'contact', 'when', 'party_size', 'message', 'send', 'thanks', 'failed'];
const words = (...list) => Object.fromEntries(keys.map((k, i) => [k, list[i]]));
const LABELS = {
  en: words('About us', 'What we offer', 'Opening hours', 'Find us', 'Book', 'Your name', 'Phone or email', 'Date and time', 'Number of people', 'Message', 'Send request', 'Thank you. We will contact you to confirm.', 'Sorry, that did not send. Please try again.'),
  lv: words('Par mums', 'Piedāvājums', 'Darba laiks', 'Kā mūs atrast', 'Rezervēt', 'Jūsu vārds', 'Tālrunis vai e-pasts', 'Datums un laiks', 'Cilvēku skaits', 'Ziņa', 'Nosūtīt', 'Paldies! Mēs ar jums sazināsimies, lai apstiprinātu.', 'Neizdevās nosūtīt. Lūdzu, mēģiniet vēlreiz.'),
  ru: words('О нас', 'Что мы предлагаем', 'Часы работы', 'Как нас найти', 'Забронировать', 'Ваше имя', 'Телефон или эл. почта', 'Дата и время', 'Количество человек', 'Сообщение', 'Отправить', 'Спасибо! Мы свяжемся с вами для подтверждения.', 'Не удалось отправить. Попробуйте ещё раз.'),
};

export function renderSite(slug, page, kit = {}) {
  const colours = (kit.palette || []).map((p) => hex(p.hex, null)).filter(Boolean);
  const main = colours[0] || '#2f4858';
  const dark = [...colours].sort((a, b) => luminance(a) - luminance(b))[0] || '#1b2a33';
  const head = font(kit.heading_font, 'Georgia');
  const body = font(kit.body_font, 'Arial');
  const fonts = [head, body].map((f) => 'family=' + f.replace(/ /g, '+')).join('&');
  const lang = LABELS[page.lang] ? page.lang : 'en';
  const l = LABELS[lang];
  const tel = page.phone.replace(/[^+\d]/g, '');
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
footer{background:#f4f4f4;text-align:center;padding:28px;font-size:14px}
</style></head><body>
<header><h1>${esc(page.business_name)}</h1><p>${esc(page.tagline)}</p><p><a class="btn" href="#book">${esc(l.book)}</a></p></header>
<section><h2>${esc(l.about)}</h2><p>${esc(page.about)}</p></section>
<section><h2>${esc(l.offer)}</h2><div class="items">${page.items.map((i) => `<div><h3>${esc(i.name)}</h3><p>${esc(i.description)}</p>${i.price ? `<p class="price">${esc(i.price)}</p>` : ''}</div>`).join('')}</div></section>
<section><h2>${esc(l.hours)}</h2><p>${page.hours.map(esc).join('<br>')}</p></section>
<section><h2>${esc(l.find_us)}</h2><p>${esc(page.address)}</p><p><a target="_blank" rel="noopener" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(page.address)}">OpenStreetMap</a></p>
<p>${tel.length > 5 ? `<a href="tel:${tel}">${esc(page.phone)}</a><br>` : ''}${/^[^@\s]+@[^@\s]+$/.test(page.email) ? `<a href="mailto:${esc(page.email)}">${esc(page.email)}</a>` : ''}</p></section>
<section id="book"><h2>${esc(l.book)}</h2><form id="os-booking-form">
${field('name', l.name, 'text', true)}${field('contact', l.contact, 'text', true)}${field('when', l.when, 'text', true)}${field('party_size', l.party_size)}
<label>${esc(l.message)}<textarea name="message" rows="3"></textarea></label><button class="btn">${esc(l.send)}</button><p id="os-note" role="status"></p></form></section>
<footer>${esc(page.business_name)} &middot; demo by OpenSign Studio</footer>
<script>
document.getElementById('os-booking-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const note = document.getElementById('os-note');
  try {
    const r = await fetch('/api/public/booking/${slug}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
    if (!r.ok) throw new Error();
    e.target.reset();
    note.textContent = note.dataset.ok;
  } catch { note.textContent = note.dataset.fail; }
});
const note = document.getElementById('os-note'); note.dataset.ok = ${JSON.stringify(l.thanks).replace(/</g, '\\u003c')}; note.dataset.fail = ${JSON.stringify(l.failed).replace(/</g, '\\u003c')};
</script>
</body></html>`;
}

export async function runArturs(task) {
  requireAi('Arturs');
  const ctx = taskContext(task);
  const slug = ctx.clientSlug || clientSlugFromText(ctx.text) || slugify(task.title.replace(/^(build|website|landing page|demo)( for)?/i, ''));
  const brief = latestClientOutput(slug, 'brief');
  const kitOut = latestClientOutput(slug, 'brand_kit');
  if (!brief && ctx.text.trim().length < 60) {
    throw new BlockedError('No requirements brief for this client yet. Add details (business name, type, address, what they want) or run Janis first.');
  }
  const page = await generateJson({
    system: `You are Arturs, web builder at OpenSign Studio.\n${AGENCY_CONTEXT}
Write the content of a landing page. Use only facts given. Where a fact is missing (prices, items, hours, phone), write a placeholder in this exact style: [Opening hours - confirm with owner]. Never invent reviews, awards, prices or history. No empty praise or travel-guide phrases.
The page belongs to the client: never mention OpenSign Studio, landing pages, chatbots or website checks. Items are only products or services the client sells to customers (for a cafe: coffee, cakes, breakfast); never opening hours, contact details or booking. Language of every text: ${outreachLanguage()}.`,
    prompt: `Client information:\n${ctx.text.slice(0, 6000)}\n\nRequirements brief:\n${brief?.body || '(none)'}\n\nWrite 3 to 6 items.`,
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
  writeFile(join(SITES_DIR, slug), 'index.html', renderSite(slug, page, kit));
  const link = `/sites/${slug}/`;
  addOutput({ task_id: task.task_id, agent: 'Arturs', kind: 'site', title: `Demo site: ${page.business_name}`, body: JSON.stringify(page, null, 2), path: link, client_slug: slug, status: 'draft' });
  return { summary: `Demo page built at ${link}. Waiting for Boss approval before the client sees it; approving it sends the chatbot task to Rita.`, outputLink: link };
}
