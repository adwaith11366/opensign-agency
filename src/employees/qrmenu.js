// The QR menu: a fast phone page with the real menu, a photo of each dish, the business's colours and
// colour grading, and (when the client wants it) ordering from the table or for pickup.

import { fontsUrl } from './brand.js';
import { agencyHost, demoGuard } from './watermark.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '');
const img = (src, w) => (!src ? '' : /^https:\/\/images\.unsplash\.com\//.test(src) ? `${src}${src.includes('?') ? '&' : '?'}w=${w}&q=75&auto=format` : src);
const money = (n) => (n == null || n === '' ? '' : `€${Number(n).toFixed(2).replace(/\.00$/, '')}`);

/**
 * menu: [{ category, items: [{ name, desc, price, tags, photo }] }]
 * opts: { slug, demo, ordering, business, brand, cover, lang }
 */
export function renderMenuPage({ slug, demo, ordering, business: b, brand, cover, menu, labels = {} }) {
  const c = brand.colors;
  const items = menu.flatMap((cat, ci) => cat.items.map((it, ii) => ({ ...it, id: `${ci}-${ii}`, category: cat.category })));
  const vars = `--bg:${c.bg};--bg2:${c.bg2};--ink:${c.ink};--muted:${c.muted};--accent:${c.accent};--accent2:${c.accent2};--on:${c.onAccent};--soft:${c.soft};--grade:${brand.grade || 'none'};--r:${Math.min(brand.radius, 20)}px;--fd:"${brand.fonts.display}",Georgia,serif;--fb:"${brand.fonts.body}",system-ui,sans-serif;`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${demo ? '<meta name="robots" content="noindex, nofollow">' : ''}<title>${esc(b.name)} · ${esc(labels.menuTitle || 'Menu')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="${esc(fontsUrl(brand))}" rel="stylesheet" media="print" onload="this.media='all'">
<style>:root{${vars}}
*{box-sizing:border-box}html,body{overflow-x:hidden}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 var(--fb);-webkit-font-smoothing:antialiased}
.cover{position:relative;height:42vh;min-height:240px;background:#111 center/cover;display:flex;align-items:flex-end;padding:22px}
.cover::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,var(--bg) 0%,transparent 70%)}
.cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:var(--grade)}
.cover h1{position:relative;z-index:1;margin:0;font:400 clamp(34px,9vw,60px)/1 var(--fd)}
.cover p{position:relative;z-index:1;margin:6px 0 0;color:var(--muted)}
.cover div{position:relative;z-index:1}
.tabs{position:sticky;top:0;z-index:5;display:flex;gap:8px;overflow-x:auto;padding:12px 16px;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(10px);scrollbar-width:none}
.tabs a{flex:none;padding:8px 14px;border-radius:999px;border:1px solid var(--soft);color:var(--ink);text-decoration:none;font-size:14px;white-space:nowrap}
.tabs a.on{background:var(--accent);color:var(--on);border-color:var(--accent)}
main{padding:6px 16px 120px;max-width:820px;margin:0 auto}
h2{font:400 28px/1.1 var(--fd);margin:28px 0 12px}
.item{display:grid;grid-template-columns:96px 1fr;gap:14px;padding:12px;border-radius:var(--r);background:var(--bg2);margin-bottom:10px;align-items:center}
.item img{width:96px;height:96px;border-radius:calc(var(--r) - 4px);object-fit:cover;filter:var(--grade);background:var(--soft)}
.item.noimg{grid-template-columns:1fr}
.item>div{min-width:0}.item h3{margin:0;font-size:17px;overflow-wrap:anywhere}.item p{margin:2px 0 6px;color:var(--muted);font-size:14px}
.row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.price{font-weight:700;color:var(--accent)}
.tag{font-size:11px;border:1px solid var(--soft);border-radius:999px;padding:1px 7px;margin-right:4px;color:var(--muted)}
.add{border:0;border-radius:999px;background:var(--accent);color:var(--on);font:600 14px var(--fb);padding:8px 14px;cursor:pointer}
.qty{display:inline-flex;align-items:center;gap:10px}.qty button{width:30px;height:30px;border-radius:50%;border:1px solid var(--accent);background:none;color:var(--ink);font-size:18px;cursor:pointer}
.bar{position:fixed;left:12px;right:12px;bottom:12px;z-index:10;display:none;justify-content:space-between;align-items:center;padding:14px 18px;border-radius:999px;background:var(--accent);color:var(--on);font-weight:700;border:0;font-size:16px;cursor:pointer;box-shadow:0 10px 30px rgba(0,0,0,.3)}
.bar.on{display:flex}
.sheet{position:fixed;inset:0;z-index:20;background:rgba(0,0,0,.5);display:none;align-items:flex-end}
.sheet.on{display:flex}
.panel{background:var(--bg);width:100%;max-height:88vh;overflow:auto;border-radius:20px 20px 0 0;padding:20px;max-width:820px;margin:0 auto}
.panel h2{margin-top:0}.panel label{display:block;margin:10px 0 4px;font-size:14px;color:var(--muted)}
.panel input,.panel textarea,.panel select{width:100%;padding:12px;border-radius:12px;border:1px solid var(--soft);background:var(--bg2);color:var(--ink);font:inherit}
.panel .line{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--soft)}
.big{width:100%;margin-top:16px;padding:15px;border:0;border-radius:999px;background:var(--accent);color:var(--on);font:700 16px var(--fb);cursor:pointer}
.note{font-size:13px;color:var(--muted);text-align:center;margin:12px 0}
.demo{background:#fff4d6;color:#5b4300;text-align:center;font-size:13px;padding:8px}
footer{text-align:center;color:var(--muted);font-size:13px;padding:24px}
footer a{color:inherit}
</style></head><body>
${demo ? `<div class="demo">Demo menu prepared for ${esc(b.name)} by OpenSign AI, not affiliated. ${ordering ? 'Orders here are not sent.' : ''}</div>` : ''}
<header class="cover">${cover ? `<img src="${esc(img(cover, 1200))}" alt="">` : ''}<div>${b.logo ? `<img class="logo" src="${esc(b.logo)}" alt="" style="height:56px;width:auto;max-width:60vw;object-fit:contain;display:block;margin-bottom:8px">` : ''}<h1>${esc(b.name)}</h1><p>${esc(labels.tagline || b.address || '')}</p></div></header>
<nav class="tabs" id="tabs">${menu.map((cat, i) => `<a href="#c${i}"${i ? '' : ' class="on"'}>${esc(cat.category)}</a>`).join('')}</nav>
<main>
${menu.map((cat, ci) => `<section id="c${ci}"><h2>${esc(cat.category)}</h2>${cat.items.map((it, ii) => `
  <article class="item${it.photo ? '' : ' noimg'}">${it.photo ? `<img src="${esc(img(it.photo, 300))}" alt="${esc(it.name)}" loading="lazy">` : ''}<div>
    <h3>${esc(it.name)}</h3>${it.desc ? `<p>${esc(it.desc)}</p>` : ''}${(it.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
    <div class="row"><span class="price">${money(it.price)}</span>${ordering && it.price != null ? `<span data-id="${ci}-${ii}"><button class="add" data-add="${ci}-${ii}">Add</button></span>` : ''}</div>
  </div></article>`).join('')}</section>`).join('\n')}
</main>
<footer>${esc(b.address || '')}${b.phone ? ` · <a href="tel:${esc(String(b.phone).replace(/[^+\d]/g, ''))}">${esc(b.phone)}</a>` : ''}<br><a href="./">Website</a></footer>
${ordering ? `<button class="bar" id="bar"><span id="barCount"></span><span id="barTotal"></span></button>
<div class="sheet" id="sheet"><div class="panel">
  <h2>Your order</h2><div id="lines"></div>
  <div class="line" style="border:0;font-weight:700"><span>Total</span><span id="total"></span></div>
  <form id="orderForm">
    <label for="o-where">Where</label><select id="o-where" name="where"><option value="table">At my table</option><option value="pickup">Pickup</option></select>
    <div id="o-tablebox"><label for="o-table">Table number</label><input id="o-table" name="table" inputmode="numeric" maxlength="4"></div>
    <label for="o-name">Name</label><input id="o-name" name="name" required maxlength="60">
    <label for="o-phone">Phone</label><input id="o-phone" name="phone" type="tel" maxlength="30">
    <label for="o-note">Note for the kitchen (optional)</label><textarea id="o-note" name="note" rows="2" maxlength="300"></textarea>
    <button class="big" type="submit">${demo ? 'Try a demo order' : 'Send order'}</button>
    <p class="note">${demo ? 'This is a demo: nothing is sent.' : 'You pay at the counter.'}</p>
  </form>
  <button class="big" style="background:none;color:var(--ink);border:1px solid var(--soft)" id="close">Keep looking</button>
</div></div>` : ''}
<script>
const MENU = ${js(items.map((i) => ({ id: i.id, name: i.name, price: i.price })))}, ORDER = ${js({ slug, demo: Boolean(demo), on: Boolean(ordering) })};
// Category tabs follow the scroll.
const tabs = [...document.querySelectorAll('#tabs a')];
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { tabs.forEach((t) => t.classList.toggle('on', t.getAttribute('href') === '#' + e.target.id)); document.querySelector('#tabs a.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); } }), { rootMargin: '-40% 0px -55% 0px' });
document.querySelectorAll('main section').forEach((s) => io.observe(s));
if (ORDER.on) {
  const cart = {};
  const params = new URLSearchParams(location.search);
  const money = (n) => '€' + n.toFixed(2).replace(/\\.00$/, '');
  if (params.get('t')) { document.getElementById('o-table').value = params.get('t'); }
  const total = () => Object.entries(cart).reduce((s, [id, q]) => s + q * MENU.find((m) => m.id === id).price, 0);
  function draw() {
    document.querySelectorAll('[data-id]').forEach((box) => {
      const q = cart[box.dataset.id] || 0;
      box.innerHTML = q ? '<span class="qty"><button data-dec="' + box.dataset.id + '" aria-label="Fewer">−</button>' + q + '<button data-add="' + box.dataset.id + '" aria-label="More">+</button></span>' : '<button class="add" data-add="' + box.dataset.id + '">Add</button>';
    });
    const n = Object.values(cart).reduce((a, b) => a + b, 0);
    const bar = document.getElementById('bar');
    bar.classList.toggle('on', n > 0);
    document.getElementById('barCount').textContent = n + (n === 1 ? ' item · View order' : ' items · View order');
    document.getElementById('barTotal').textContent = money(total());
    document.getElementById('lines').innerHTML = Object.entries(cart).map(([id, q]) => { const m = MENU.find((x) => x.id === id); return '<div class="line"><span>' + q + ' × ' + m.name.replace(/</g, '&lt;') + '</span><span>' + money(q * m.price) + '</span></div>'; }).join('');
    document.getElementById('total').textContent = money(total());
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-add]'), d = e.target.closest('[data-dec]');
    if (a) { cart[a.dataset.add] = (cart[a.dataset.add] || 0) + 1; draw(); }
    if (d) { cart[d.dataset.dec]--; if (cart[d.dataset.dec] <= 0) delete cart[d.dataset.dec]; draw(); }
  });
  const sheet = document.getElementById('sheet');
  document.getElementById('bar').onclick = () => sheet.classList.add('on');
  document.getElementById('close').onclick = () => sheet.classList.remove('on');
  const where = document.getElementById('o-where');
  where.onchange = () => { document.getElementById('o-tablebox').style.display = where.value === 'table' ? '' : 'none'; };
  document.getElementById('orderForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const panel = sheet.querySelector('.panel');
    if (ORDER.demo) { panel.innerHTML = '<h2>Demo order made</h2><p>' + money(total()) + '. This is a demo, so nothing was sent.</p>'; return; }
    try {
      const r = await fetch('/api/public/order/' + ORDER.slug, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, items: Object.entries(cart).map(([id, q]) => ({ id, q })) }) });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || 'Order failed');
      panel.innerHTML = '<h2>Order ' + out.number + ' sent</h2><p>Total ' + money(out.total) + '. We have it and will bring it ' + (f.where === 'table' ? 'to your table.' : 'when it is ready.') + '</p>';
    } catch (err) { alert(err.message + ' Please ask at the counter.'); }
  };
  draw();
}
</script>
${demo ? demoGuard({ host: agencyHost(), business: b.name }) : ''}
</body></html>`;
}
