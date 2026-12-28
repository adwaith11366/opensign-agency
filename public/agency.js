/* Dashboard pages: search report, Websites, Company mail and Ledger. Loaded by app.js, which passes its helpers. */
window.agencyPages = ({ $view, $modal, api, esc, fmt, badge, link, toast, live, parseHash, openTask, loadCounts }) => {
  const post = (path, body) => api(path, { method: 'POST', body: body || {} });
  const tiles = (list) => `<div class="grid g4" style="margin-bottom:14px">${list.map(([l, v]) => `<div class="panel stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('')}</div>`;
  const closeModal = () => ($modal.innerHTML = '');
  function modal(html) {
    $modal.innerHTML = `<div class="modal-bg"><div class="modal"><button class="btn close" id="x">Close</button>${html}</div></div>`;
    document.getElementById('x').onclick = closeModal;
    $modal.querySelector('.modal-bg').onmousedown = (e) => e.target.classList.contains('modal-bg') && closeModal();
  }
  const run = async (fn, msg, after) => { try { const r = await fn(); toast(typeof msg === 'function' ? msg(r) : msg); if (after) await after(r); loadCounts(); } catch (err) { toast(err.message); } };
  const wireTasks = () => $view.querySelectorAll('[data-task]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openTask(a.dataset.task); }));

  // ---------- editing one message ----------
  function editMessage(outputId, title, body, after) {
    modal(`<h2 style="margin:0 0 8px">Edit: ${esc(title)}</h2><p class="muted small">For an email, keep the first line that starts with "Subject:".</p>
      <textarea id="em" style="min-height:340px;width:100%"></textarea><button class="btn primary" id="em-save" style="margin-top:12px">Save</button>`);
    document.getElementById('em').value = body || '';
    document.getElementById('em-save').onclick = () => run(() => api(`/api/outputs/${outputId}`, { method: 'PATCH', body: { body: document.getElementById('em').value } }), 'Saved', async () => { closeModal(); await after(); });
  }

  async function sendMail(outputId, to, after) {
    const { mail } = await api('/api/system');
    if (!mail.configured || typeof mail.live !== 'boolean') return toast(mail.problem || 'Email sending is not set up yet');
    if (!confirm(mail.live ? `Send this email to ${to} now? It can't be undone.` : 'Test mode: send a test copy to your own inbox?')) return undefined;
    return run(() => post(`/api/outputs/${outputId}/send`), (r) => (r.test ? 'Test sent to your inbox' : `Sent to ${r.to}`), after);
  }

  // ---------- editing one website ----------
  const FONTS = ['Fraunces', 'Shippori Mincho', 'Playfair Display', 'Cormorant Garamond', 'Rubik Mono One', 'Yatra One', 'DM Serif Display', 'Italiana', 'Young Serif', 'Anton', 'Gloock', 'Bodoni Moda', 'Syne', 'Instrument Serif', 'Archivo Black', 'Lora', 'Inter', 'Zen Kaku Gothic New', 'Work Sans', 'Karla', 'Rubik', 'Mukta', 'DM Sans', 'Jost', 'Manrope', 'Barlow', 'Nunito', 'Figtree', 'Outfit', 'Instrument Sans', 'Archivo', 'Nunito Sans', 'Plus Jakarta Sans'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  // Menus are typed as text: "## Category" lines, then "Name | description | price | tags".
  const menuToText = (menu) => (menu || []).map((c) => `## ${c.category}\n${c.items.map((i) => [i.name, i.desc || '', i.price ?? '', (i.tags || []).join(', ')].join(' | ')).join('\n')}`).join('\n\n');
  const textToMenu = (t) => {
    const out = [];
    for (const raw of String(t || '').split('\n')) {
      const l = raw.trim();
      if (!l) continue;
      if (l.startsWith('##')) { out.push({ category: l.replace(/^#+\s*/, ''), items: [] }); continue; }
      if (!out.length) out.push({ category: 'Menu', items: [] });
      const [name, desc = '', price = '', tags = ''] = l.split('|').map((x) => x.trim());
      out[out.length - 1].items.push({ name, desc, price: price.replace(',', '.').replace(/[^\d.]/g, ''), tags: tags.split(',').map((x) => x.trim()).filter(Boolean) });
    }
    return out.filter((c) => c.items.length);
  };

  function editWebsite(w, after) {
    const p = w.page;
    if (!p) return toast('This page was made before editing existed. Ask Arturs to build it again.');
    if (p.template !== 'cinematic') return editSimple(w, after);
    const b = p.business;
    const c = p.copy;
    const col = p.brand.colors;
    const input = (id, label, v, wide) => `<div${wide ? ' style="grid-column:1/-1"' : ''}><label for="${id}">${label}</label><input type="text" id="${id}" style="width:100%" value="${esc(v || '')}"></div>`;
    const color = (k, label) => `<label style="display:flex;align-items:center;gap:8px;margin:4px 0"><input type="color" data-col="${k}" value="${esc(col[k])}"> ${label}</label>`;
    const font = (k) => `<select data-font="${k}" style="width:100%">${FONTS.map((f) => `<option ${f === p.brand.fonts[k] ? 'selected' : ''}>${f}</option>`).join('')}</select>`;
    modal(`<h2 style="margin:0 0 4px">Edit website: ${esc(b.name)}</h2>
      <p class="muted small">${w.status === 'draft' ? 'Not public yet.' : w.online ? 'Saving changes the public page straight away.' : 'Offline.'} Facts come from ${esc((p.sources || []).find((s) => s.fact && /OpenStreetMap/.test(s.source))?.source || 'OpenStreetMap')}. <a href="${esc(w.path)}" target="_blank">Open the page</a></p>
      <div class="actions" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 14px">
        <button class="btn small" data-re="look">New look</button><button class="btn small" data-re="photos">New photos</button><button class="btn small" data-re="words">Write the words again</button>
        ${w.lead_id ? `<button class="btn small" data-details="${w.lead_id}">Business details and photos</button>` : ''}
      </div>
      <h3>Business</h3>
      <div class="grid g2">${input('e-name', 'Name', b.name)}${input('e-phone', 'Phone', b.phone)}${input('e-address', 'Address', b.address, true)}</div>
      <h3 style="margin-top:14px">Words</h3>
      <div class="grid g2">${input('e-eyebrow', 'Line above the title', c.eyebrow)}${input('e-title', 'Title (2 to 4 words)', c.heroTitle)}${input('e-sub', 'Line under the title', c.heroSub, true)}${input('e-late', 'Closing line of the opening scene', c.heroLate, true)}${input('e-story', 'Story headline', c.storyHead, true)}</div>
      <label for="e-lead">Story text</label><textarea id="e-lead" style="min-height:70px">${esc(c.storyLead)}</textarea>
      <h3 style="margin-top:14px">${esc(p.labels?.menuTitle || 'Menu')}</h3>
      <p class="muted small">One line per item: <code>Name | description | price | tags</code>. Start a category with <code>## Name</code>. Leave the price empty when you don't know it.</p>
      <textarea id="e-menu" style="min-height:160px;font-family:monospace;font-size:12.5px">${esc(menuToText(p.menu))}</textarea>
      <label><input type="checkbox" id="e-sample" ${p.menuSample ? 'checked' : ''}> This is a sample, not the real ${esc(p.labels?.menu || 'menu')} (the page says so)</label>
      <h3 style="margin-top:14px">Opening hours</h3>
      <div class="grid g2">${[1, 2, 3, 4, 5, 6, 0].map((d) => { const h = (b.hours || {})[d]; return `<div style="display:flex;gap:6px;align-items:center"><span style="width:90px">${DAYS[d]}</span><input type="time" data-open="${d}" value="${esc(h?.open || '')}"> – <input type="time" data-close="${d}" value="${esc(h?.close || '')}"></div>`; }).join('')}</div>
      <p class="muted small">Leave both empty for a closed day.</p>
      <h3 style="margin-top:14px">Look</h3>
      <div class="grid g2"><div>${color('bg', 'Background')}${color('bg2', 'Second background')}${color('ink', 'Text')}</div><div>${color('muted', 'Quiet text')}${color('accent', 'Buttons and accents')}${color('accent2', 'Second accent')}</div>
      <div><label>Headline font</label>${font('display')}</div><div><label>Text font</label>${font('body')}</div>
      <div><label for="e-radius">Corners</label><select id="e-radius">${[4, 10, 18, 26].map((r) => `<option value="${r}" ${r === p.brand.radius ? 'selected' : ''}>${{ 4: 'Sharp', 10: 'Slight', 18: 'Round', 26: 'Very round' }[r]}</option>`).join('')}</select></div>
      <div><label for="e-fx">Opening effect</label><select id="e-fx">${['steam', 'embers', 'flour', 'bubbles', 'petals', 'none'].map((x) => `<option ${x === p.brand.particles ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
      <label style="margin-top:12px"><input type="checkbox" id="e-demo" ${p.demo ? 'checked' : ''}> Demo: "not affiliated" notice, hidden from search engines, bookings not sent</label>
      <button class="btn primary" id="e-save" style="margin-top:14px">Save website</button>`);
    const val = (id) => document.getElementById(id).value;
    $modal.querySelectorAll('[data-details]').forEach((x) => (x.onclick = () => openDetails(Number(x.dataset.details), after)));
    $modal.querySelectorAll('[data-re]').forEach((x) => (x.onclick = async () => {
      x.disabled = true; x.textContent = 'Working…';
      await run(() => post(`/api/websites/${w.id}/rebuild`, { [x.dataset.re]: true }), 'Rebuilt. Open the page to see it.', async () => { closeModal(); await after(); });
    }));
    document.getElementById('e-save').onclick = () => {
      const demo = document.getElementById('e-demo').checked;
      if (p.demo && !demo && !confirm('Turn off the demo notice? Do this only when the owner has agreed to the website.')) return;
      const hours = {};
      for (let d = 0; d < 7; d++) { const o = $modal.querySelector(`[data-open="${d}"]`).value; const cl = $modal.querySelector(`[data-close="${d}"]`).value; hours[d] = o && cl ? { open: o, close: cl } : null; }
      run(() => api(`/api/websites/${w.id}`, { method: 'PUT', body: {
        name: val('e-name'), phone: val('e-phone'), address: val('e-address'),
        copy: { eyebrow: val('e-eyebrow'), heroTitle: val('e-title'), heroSub: val('e-sub'), heroLate: val('e-late'), storyHead: val('e-story'), storyLead: val('e-lead') },
        menu: textToMenu(val('e-menu')), menuSample: document.getElementById('e-sample').checked, hours,
        colors: Object.fromEntries([...$modal.querySelectorAll('[data-col]')].map((i) => [i.dataset.col, i.value])),
        fonts: Object.fromEntries([...$modal.querySelectorAll('[data-font]')].map((i) => [i.dataset.font, i.value])),
        radius: Number(val('e-radius')), particles: val('e-fx'), demo,
      } }), 'Website saved', async () => { closeModal(); await after(); });
    };
    return undefined;
  }

  // The first, simple demo pages (before the cinematic template).
  function editSimple(w, after) {
    const p = w.page;
    const item = (i = {}) => `<div class="site-item"><input type="text" data-k="name" placeholder="Name" value="${esc(i.name || '')}"><input type="text" data-k="price" placeholder="Price" value="${esc(i.price || '')}"><button type="button" class="btn small danger" data-del>Remove</button><input type="text" data-k="description" class="wide" placeholder="Description" value="${esc(i.description || '')}"></div>`;
    const input = (id, label, v) => `<label for="${id}">${label}</label><input type="text" id="${id}" style="width:100%" value="${esc(v || '')}">`;
    modal(`<h2 style="margin:0 0 4px">Edit website: ${esc(w.name)}</h2><p class="muted small">An older, simple page. ${w.lead_id ? 'To give it the new cinematic look, use "Build the new website" on the Websites page.' : ''}</p>
      ${input('w-name', 'Name', p.business_name)}${input('w-tag', 'Line under the name', p.tagline)}
      <label for="w-about">About</label><textarea id="w-about" style="min-height:90px"></textarea>
      <label>Products or services</label><div id="w-items">${p.items.map(item).join('')}</div><button type="button" class="btn small" id="w-add">Add one</button>
      <label for="w-hours">Opening hours, one line each</label><textarea id="w-hours" style="min-height:110px"></textarea>
      <div class="grid g2"><div>${input('w-address', 'Address', p.address)}</div><div>${input('w-phone', 'Phone', p.phone)}</div></div>
      <label style="margin-top:12px"><input type="checkbox" id="w-demo" ${p.demo ? 'checked' : ''}> Demo notice, and send no bookings</label>
      <button class="btn primary" id="w-save" style="margin-top:12px">Save website</button>`);
    document.getElementById('w-about').value = p.about || '';
    document.getElementById('w-hours').value = (p.hours || []).join('\n');
    const list = document.getElementById('w-items');
    list.onclick = (e) => e.target.matches('[data-del]') && e.target.parentElement.remove();
    document.getElementById('w-add').onclick = () => list.insertAdjacentHTML('beforeend', item());
    const val = (id) => document.getElementById(id).value;
    document.getElementById('w-save').onclick = () => run(() => api(`/api/websites/${w.id}`, { method: 'PUT', body: {
      business_name: val('w-name'), tagline: val('w-tag'), about: val('w-about'), hours: val('w-hours').split('\n'), address: val('w-address'), phone: val('w-phone'), demo: document.getElementById('w-demo').checked,
      items: [...list.children].map((d) => Object.fromEntries([...d.querySelectorAll('[data-k]')].map((i) => [i.dataset.k, i.value]))),
    } }), 'Website saved', async () => { closeModal(); await after(); });
  }

  // ---------- business details: what the agents may use ----------
  const reviewsToText = (list) => (list || []).map((r) => `${r.author} | ${r.platform || 'Google'} | ${r.rating || 5} | ${r.url || ''}\n${r.quote}`).join('\n\n');
  const textToReviews = (t) => String(t || '').split(/\n\s*\n/).map((block) => { const [head, ...rest] = block.trim().split('\n'); const [author = '', platform = 'Google', rating = '5', url = ''] = (head || '').split('|').map((x) => x.trim()); return { author, platform, rating: Number(rating) || 5, url, quote: rest.join(' ').trim() }; }).filter((r) => r.author && r.quote);
  const storyToText = (list) => (list || []).map((s) => `${s.fact} | ${s.source}`).join('\n');
  const textToStory = (t) => String(t || '').split('\n').map((l) => { const [fact, source = ''] = l.split('|').map((x) => x.trim()); return { fact, source }; }).filter((s) => s.fact);

  async function openDetails(leadId, after) {
    const { lead: l, details: d, photos } = await api(`/api/leads/${leadId}/details`);
    const f = d.facts || {};
    const fact = (k, label, hint) => `<div><label for="d-${k}">${label}</label><input type="text" id="d-${k}" style="width:100%" placeholder="${esc(hint)}" value="${esc(f[k] || '')}"></div>`;
    const site = (await api('/api/websites')).find((w) => w.lead_id === leadId && w.template === 'cinematic');
    modal(`<h2 style="margin:0 0 4px">Business details: ${esc(l.name)}</h2>
      <p class="muted small">${esc([l.category, l.address, l.phone, l.email].filter(Boolean).join(' · '))}. The agents use only what you put here and what OpenStreetMap lists. <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.name} ${l.address || 'Riga'}`)}" target="_blank">Open on Google Maps</a> to copy the real menu and reviews.</p>
      <h3>Menu, services or prices</h3>
      <p class="muted small">One line per item: <code>Name | description | price | tags</code>, a category starts with <code>## Name</code>. Only what you have seen; leave a price empty if you're not sure.</p>
      <textarea id="d-menu" style="min-height:140px;font-family:monospace;font-size:12.5px" placeholder="## Coffee&#10;Flat white | Double shot, steamed milk | 3.50 | &#10;## Cakes&#10;Honey cake | | 4.20 | V">${esc(menuToText(d.menu))}</textarea>
      <h3 style="margin-top:12px">Real reviews</h3>
      <p class="muted small">Copy them word for word. First line: <code>First name and initial | platform | stars | link</code>, then the review. A blank line between reviews.</p>
      <textarea id="d-reviews" style="min-height:120px;font-size:13px" placeholder="Anna K. | Google | 5 | https://maps.google.com/...&#10;Great coffee and very friendly staff.">${esc(reviewsToText(d.reviews))}</textarea>
      <h3 style="margin-top:12px">Facts for the story</h3>
      <p class="muted small">One per line: <code>fact | where you saw it</code>. For example, the year they opened, from their Facebook page.</p>
      <textarea id="d-story" style="min-height:70px;font-size:13px">${esc(storyToText(d.story))}</textarea>
      <h3 style="margin-top:12px">Questions the chatbot can answer</h3>
      <div class="grid g2">${fact('parking', 'Parking', 'Street parking on …')}${fact('wifi', 'Wifi', 'Free wifi.')}${fact('dogs', 'Pets', 'Dogs welcome on the terrace.')}${fact('access', 'Access', 'Step-free entrance.')}${fact('vegan', 'Vegan or vegetarian', 'Oat milk for any drink.')}${fact('retail', 'Things to take home', 'Coffee beans to take home.')}</div>
      <div class="grid g2" style="margin-top:8px"><div><label for="d-book">Bookings on the website</label><select id="d-book" style="width:100%"><option value="">Decide by the kind of business</option><option value="yes" ${d.takesBookings === true ? 'selected' : ''}>Yes, show the booking form</option><option value="no" ${d.takesBookings === false ? 'selected' : ''}>No, no booking form</option></select></div>
      <div><label for="d-order">Online ordering link (Wolt, Bolt Food…)</label><input type="text" id="d-order" style="width:100%" value="${esc(d.orderUrl || '')}" placeholder="https://"></div></div>
      <label for="d-notes">Notes for Arturs</label><textarea id="d-notes" style="min-height:60px">${esc(d.notes || '')}</textarea>
      <h3 style="margin-top:12px">Photos of this business (${photos.length})</h3>
      <div class="photo-grid">${photos.map((ph) => `<figure><img src="${esc(ph.src)}" alt=""><figcaption>${ph.role === 'hero' ? '<b>Opening shot</b> · ' : ''}${esc(ph.source || '')}</figcaption></figure>`).join('') || '<p class="muted small">None yet. Add them on the Photos page (only with the owner\'s permission).</p>'}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button class="btn primary" id="d-save">Save details</button>${site ? '<button class="btn" id="d-save-build">Save and rebuild the website</button>' : ''}<a class="btn" href="#photos?lead=${l.id}">Add photos</a><button class="btn" id="d-ws">Workspace</button></div>`);
    document.getElementById('d-ws').onclick = () => run(() => post('/api/workspaces', { leadId }), 'Workspace open', (w) => { closeModal(); location.hash = `#workspace?id=${w.id}`; });
    const v = (id) => document.getElementById(id).value;
    const body = () => ({
      menu: textToMenu(v('d-menu')), reviews: textToReviews(v('d-reviews')), story: textToStory(v('d-story')),
      facts: Object.fromEntries(['parking', 'wifi', 'dogs', 'access', 'vegan', 'retail'].map((k) => [k, v(`d-${k}`)])),
      takesBookings: v('d-book') === 'yes' ? true : v('d-book') === 'no' ? false : null, orderUrl: v('d-order'), notes: v('d-notes'),
    });
    document.getElementById('d-save').onclick = () => run(() => api(`/api/leads/${leadId}/details`, { method: 'PUT', body: body() }), 'Details saved. The next website build uses them.', async () => { closeModal(); if (after) await after(); });
    const sb = document.getElementById('d-save-build');
    if (sb) sb.onclick = async () => {
      sb.disabled = true; sb.textContent = 'Rebuilding…';
      await run(async () => { await api(`/api/leads/${leadId}/details`, { method: 'PUT', body: body() }); return post(`/api/websites/${site.id}/rebuild`, { words: true, photos: photos.length > 0 }); }, 'Saved and rebuilt', async () => { closeModal(); if (after) await after(); });
    };
  }
  window.openBusinessDetails = (id) => openDetails(id, null);

  // ---------- search report ----------
  async function viewPackage(params) {
    const task = params.get('task') || '';
    const leads = params.get('leads') || '';
    const project = params.get('project') || '';
    const qs = new URLSearchParams({ ...(task ? { task } : {}), ...(leads ? { leads } : {}), ...(project ? { project } : {}) });
    const open = new Set();
    const render = async () => {
      const r = await api(`/api/packages?${qs}`);
      if (parseHash().view !== 'package') return;
      const n = (k) => r.items.filter((i) => i[k]).length;
      const busy = r.work.filter((t) => ['Queued', 'In Progress'].includes(t.status));
      const stuck = r.work.filter((t) => t.status === 'Blocked');
      const block = (o, label, i) => !o ? `<div class="pack-cell"><b>${label}</b><div class="muted small">${label === 'Email' && !i.lead.email ? 'No email address listed, so no email.' : 'Not made yet.'}</div></div>`
        : `<div class="pack-cell"><b>${label}</b> ${badge(o.status)}<details data-k="${o.id}" ${open.has(String(o.id)) ? 'open' : ''}><summary class="small">Read</summary><pre class="out">${esc(o.body)}</pre></details>
          <div class="actions"><button class="btn small" data-edit="${o.id}">Edit</button>${o.kind === 'message' ? `<button class="btn small" data-copy="${o.id}">Copy</button>` : ''}${o.status === 'approved' ? (o.send_to ? `<button class="btn small primary" data-send="${o.id}">Send</button>` : `<button class="btn small" data-sent="${o.id}">I sent it</button>`) : ''}</div>${o.send_problem && o.status !== 'sent' ? `<div class="small muted">${esc(o.send_problem)}</div>` : ''}</div>`;
      $view.innerHTML = `
        <div class="page-head"><div><h1>Approvals for ${project ? `project ${esc(project)}` : 'these shops'}</h1><p>${r.task ? `<a href="#" data-task="${esc(task)}">${esc(task)}</a>: ${esc(r.task.title)}. ` : ''}Each business with its email, message and demo website. Nothing goes out until you approve and send it.</p></div>
          <div style="display:flex;gap:8px">${project ? `<a class="btn" href="#project?id=${esc(project)}">Project</a>` : `<a class="btn" href="#leads">Leads list</a>`}<button class="btn" id="pk-print">Print / PDF</button></div></div>
        ${r.task && ['Queued', 'In Progress'].includes(r.task.status) ? '<div class="notice">Andris is still searching. This page fills in by itself.</div>' : ''}
        ${r.task?.output_summary ? `<div class="panel small" style="margin-bottom:14px">${esc(r.task.output_summary)}</div>` : ''}
        ${busy.length ? `<div class="notice">Still working: ${busy.map((t) => `${esc(t.agent)} (${esc(t.title)})`).join('; ')}.</div>` : ''}
        ${stuck.map((t) => `<div class="notice"><b>${esc(t.agent)} is blocked:</b> ${esc(t.blocked_reason)} <a href="#" data-task="${esc(t.task_id)}">Open ${esc(t.task_id)}</a></div>`).join('')}
        ${tiles([['Businesses', r.items.length], ['Emails written', n('email')], ['Messages written', n('message')], ['Demo websites', n('site')]])}
        <div class="grid">${r.items.map((i) => {
          const l = i.lead;
          const drafts = [i.site, i.email, i.message].filter((o) => o?.status === 'draft').length;
          const page = i.site ? (() => { try { return JSON.parse(i.site.body); } catch { return null; } })() : null;
          return `<div class="approval"><div class="head"><div><b style="font-size:16px">${esc(l.name)}</b> <span class="badge s-Queued">${esc(l.status)}</span>
            <div class="small muted">${esc([l.category, l.address, l.email, l.phone].filter(Boolean).join(' · '))}</div>
            <div class="small"><b>${esc(l.need || '')}</b> ${esc(l.evidence || '')}</div></div>
            ${drafts ? `<button class="btn good" data-all="${l.id}">Approve all ${drafts}</button>` : ''}</div>
          <div class="grid g3 pack">
            <div class="pack-cell"><b>Demo website</b> ${i.site ? badge(i.site.status) : ''}${i.site ? `<div class="small" style="margin:6px 0">${(page?.hours || []).map(esc).join('<br>') || ''}<div class="muted">${page?.source ? esc(page.source) : ''}</div></div>
              <div class="actions">${link(i.site.path, 'Open website')} <button class="btn small" data-site="${i.site.id}">Edit</button> ${link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.name} ${l.address || 'Riga'}`)}`, 'Compare on Google')}</div>` : '<div class="muted small">Not made yet.</div>'}</div>
            ${block(i.email, 'Email', i)}${block(i.message, 'Message', i)}
          </div>${i.followup || i.qa ? `<div class="grid g3 pack">${i.followup ? block(i.followup, 'Follow-up email', i) : ''}${i.qa ? `<div class="pack-cell"><b>Checked by Oskars</b><div class="small" style="color:${/^OK/.test(i.qa.title) ? 'var(--good)' : 'var(--bad)'}">${esc(i.qa.body)}</div></div>` : ''}${i.look || i.chatbot ? `<div class="pack-cell small"><b>Look</b> ${esc(i.look ? JSON.parse(i.look.body).look : '-')}${i.look ? ` <span class="muted">${esc(JSON.parse(i.look.body).reason)}</span>` : ''}<br><b>Chatbot</b> ${i.chatbot ? 'added' : '-'}</div>` : ''}</div>` : ''}</div>`;
        }).join('') || '<div class="panel empty">Nothing here yet.</div>'}</div>`;
      const outs = r.items.flatMap((i) => [i.email, i.message, i.followup]).filter(Boolean);
      const find = (id) => outs.find((o) => String(o.id) === id);
      wireTasks();
      document.getElementById('pk-print').onclick = () => { $view.querySelectorAll('details').forEach((d) => (d.open = true)); window.print(); };
      $view.querySelectorAll('details[data-k]').forEach((d) => (d.ontoggle = () => (d.open ? open.add(d.dataset.k) : open.delete(d.dataset.k))));
      $view.querySelectorAll('[data-all]').forEach((b) => (b.onclick = () => run(() => post(`/api/packages/${b.dataset.all}/approve`), 'Approved. The demo website is public; send the email when you are ready.', render)));
      $view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => { const o = find(b.dataset.edit); editMessage(o.id, o.title, o.body, render); }));
      $view.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => navigator.clipboard.writeText(find(b.dataset.copy).body).then(() => toast('Copied'))));
      $view.querySelectorAll('[data-send]').forEach((b) => (b.onclick = () => sendMail(b.dataset.send, find(b.dataset.send).send_to, render)));
      $view.querySelectorAll('[data-sent]').forEach((b) => (b.onclick = () => run(() => post(`/api/outputs/${b.dataset.sent}/decide`, { action: 'mark_sent' }), 'Marked as sent', render)));
      $view.querySelectorAll('[data-site]').forEach((b) => (b.onclick = async () => { const w = (await api('/api/websites')).find((x) => String(x.id) === b.dataset.site); if (w) editWebsite(w, render); }));
    };
    await render();
    live(render, 8000);
  }

  // ---------- Projects (Mara keeps them up to date) ----------
  const STEP = { '-': 'muted', 'Waiting for approval': '', Approved: 'good', Online: 'good', Sent: 'good', OK: 'good', Added: 'good', 'Problems found': 'bad', 'No email address': 'muted' };
  const step = (v) => `<span class="small ${STEP[v] === 'good' ? 'ok' : STEP[v] === 'bad' ? 'bad' : STEP[v] === 'muted' ? 'muted' : ''}">${esc(v)}</span>`;
  async function viewProjects() {
    const render = async () => {
      const list = await api('/api/projects');
      if (parseHash().view !== 'projects') return;
      $view.innerHTML = `
        <div class="page-head"><div><h1>Projects</h1><p>Every request you give, by date. Mara keeps each one up to date: the shops, their details and contacts, and what every employee has done.</p></div>
          <div style="display:flex;gap:8px"><a class="btn" href="#ledger?tab=projects">Google Sheet</a><a class="btn primary" href="#assign?agent=Mara">Give Mara a task</a></div></div>
        <div class="grid">${list.map((p) => `<a class="panel proj" href="#project?id=${p.id}">
          <div class="proj-head"><div><b>${esc(p.title)}</b><div class="small muted">Project ${p.id} · ${fmt(p.created_at)}${p.task ? ` · ${esc(p.task.task_id)} to ${esc(p.task.agent)}` : ''} · updated ${fmt(p.updated_at)}</div></div>${badge(p.working ? 'Working' : p.status)}</div>
          <div class="proj-nums">${[['Shops', p.wanted ? `${p.found}/${p.wanted}` : p.found], ['Emails', p.emails], ['Messages', p.messages], ['Websites', p.websites], ['Chatbots', p.chatbots], ['Checked', p.checked], ['Follow-ups', p.followups], ['Sent', p.sent], ['Replies', p.replies]].map(([l, v]) => `<div><b>${v}</b>${l}</div>`).join('')}</div>
          ${p.working ? `<div class="small muted">${p.working} task(s) running or waiting${p.team.length ? `: ${esc(p.team.join(', '))}` : ''}</div>` : ''}${p.blocked ? `<div class="small bad">${p.blocked} blocked</div>` : ''}</a>`).join('') || '<div class="panel empty">No projects yet. Give Mara a task like "Find me 50 shops in Riga".</div>'}</div>`;
    };
    await render();
    live(render, 6000);
  }

  async function viewProject(params) {
    const id = params.get('id');
    const state = { q: '' };
    let d;
    const draw = () => {
      const p = d.project;
      const shops = d.shops.filter((s) => !state.q || [s.lead.name, s.lead.address, s.lead.email, s.lead.phone, s.lead.category].join(' ').toLowerCase().includes(state.q.toLowerCase()));
      $view.innerHTML = `
        <div class="page-head"><div><h1>${esc(p.title)}</h1><p>Project ${p.id}, given ${fmt(p.created_at)}${p.task ? ` as <a href="#" data-task="${esc(p.task.task_id)}">${esc(p.task.task_id)}</a> to ${esc(p.task.agent)}` : ''}. ${badge(p.working ? 'Working' : p.status)}</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn primary" href="#package?project=${p.id}">Review and approve</a><a class="btn" href="#ledger?tab=projects">Google Sheet</a><button class="btn" id="pj-csv">Download CSV</button></div></div>
        ${tiles([['Shops', p.wanted ? `${p.found} of ${p.wanted}` : p.found], ['Emails / messages', `${p.emails} / ${p.messages}`], ['Demo websites', p.websites], ['Sent / replies', `${p.sent} / ${p.replies}`]])}
        <div class="grid g2" style="margin-bottom:14px;align-items:start">
          <div class="panel"><h3>Mara's updates</h3><div class="timeline" style="max-height:260px;overflow:auto">${d.log.map((x) => `<div><b>${esc(x.actor)}</b> <span class="muted small">${fmt(x.at)}</span><div class="small">${esc(x.note)}</div></div>`).join('') || '<div class="muted small">Nothing yet.</div>'}</div></div>
          <div class="panel"><h3>Who is doing what</h3><table class="list"><tbody>${d.tasks.map((t) => `<tr class="click" data-task="${esc(t.task_id)}"><td class="mono small">${esc(t.task_id)}</td><td><b>${esc(t.agent)}</b> <span class="small">${esc(t.title)}</span>${t.status === 'Blocked' ? `<div class="small bad">${esc(t.blocked_reason)}</div>` : ''}</td><td>${badge(t.status)}</td></tr>`).join('') || '<tr><td class="empty">No tasks yet.</td></tr>'}</tbody></table></div>
        </div>
        <div class="toolbar"><input type="text" id="pj-q" placeholder="Search shops" style="min-width:200px" value="${esc(state.q)}"><span class="muted small">${shops.length} shop(s)</span></div>
        <div class="panel" style="padding:0;overflow:auto"><table class="list"><thead><tr><th>Shop</th><th>Contact</th><th>Need</th><th>Look</th><th>Email</th><th>Message</th><th>Website</th><th>Chatbot</th><th>Checked</th><th>Follow-up</th><th>Sent</th><th>Replies</th></tr></thead><tbody>
        ${shops.map((s) => { const l = s.lead; return `<tr><td><b>${esc(l.name)}</b> <a href="#" class="small" data-biz="${l.id}">details</a><div class="small muted">${esc([l.category, l.address].filter(Boolean).join(' · '))}</div>${l.hours ? `<div class="small muted">${esc(l.hours)}</div>` : ''}</td>
          <td class="small">${[l.email && esc(l.email), l.phone && esc(l.phone), l.instagram && 'Instagram', l.facebook && 'Facebook'].filter(Boolean).join('<br>') || '-'}</td>
          <td class="small">${esc(l.need || '-')}</td><td class="small">${esc(s.look)}</td><td>${step(s.email)}</td><td>${step(s.message)}</td>
          <td>${s.site_path ? link(s.site_path, s.website) : step(s.website)}</td><td>${step(s.chatbot)}</td><td title="${esc(s.checked_note)}">${step(s.checked)}</td><td>${step(s.followup)}</td><td class="small">${esc(s.sent)}</td><td>${s.replies ? `<a href="#mail?box=received">${s.replies}</a>` : 0}</td></tr>`; }).join('') || '<tr><td colspan="12" class="empty">Andris has not passed any shops on yet.</td></tr>'}
        </tbody></table></div>`;
      wireTasks();
      $view.querySelectorAll('[data-biz]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openDetails(Number(a.dataset.biz), load); }));
      const q = document.getElementById('pj-q');
      q.oninput = (e) => { state.q = e.target.value; draw(); const n = document.getElementById('pj-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
      document.getElementById('pj-csv').onclick = () => {
        const cols = ['Shop', 'Kind', 'Address', 'Phone', 'Email', 'Need', 'Look', 'Email status', 'Message', 'Website', 'Chatbot', 'Checked', 'Follow-up', 'Sent', 'Replies'];
        const cell = (v) => { const s = String(v ?? ''); return '"' + (/^[=+\-@\t]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'; };
        const rows = d.shops.map((s) => [s.lead.name, s.lead.category, s.lead.address, s.lead.phone, s.lead.email, s.lead.need, s.look, s.email, s.message, s.website, s.chatbot, s.checked, s.followup, s.sent, s.replies]);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['\uFEFF' + [cols, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
        a.download = `opensign-project-${p.id}.csv`;
        a.click();
      };
    };
    const load = async () => { d = await api(`/api/projects/${encodeURIComponent(id)}`); if (parseHash().view === 'project' && !document.activeElement?.matches('#pj-q')) draw(); };
    await load();
    if (!$view.innerHTML.includes('pj-q')) draw();
    live(load, 6000);
  }

  // ---------- Workspaces: a client's own project ----------
  const STAGES = ['Collecting', 'Plan ready', 'Building', 'Review', 'Final touch', 'Published'];
  const DELIV = { website: 'Website', landing: 'Landing page', qrmenu: 'QR menu', ordering: 'Ordering from the QR menu' };

  async function viewWorkspaces() {
    const list = await api('/api/workspaces');
    $view.innerHTML = `
      <div class="page-head"><div><h1>Workspaces</h1><p>One for each client who said yes. Their needs, photos and menu come together here; Arturs builds only after you approve, then Claude gives the final touch and you publish it.</p></div>
        <a class="btn" href="#leads">Open one from the Leads list</a></div>
      <div class="grid">${list.map((w) => `<a class="panel proj" href="#workspace?id=${w.id}"><div class="proj-head"><div><b>${esc(w.lead_name)}</b><div class="small muted">${esc(w.category || '')} · ${esc(w.email || '')} · updated ${fmt(w.updated_at)}</div></div>${badge(w.status)}</div>
        <div class="small muted" style="margin-top:6px">${Object.entries(w.deliverables).filter(([, v]) => v).map(([k]) => DELIV[k]).join(' · ')}</div></a>`).join('') || '<div class="panel empty">No workspaces yet. One opens by itself when a client replies that they want to go ahead, or click "Workspace" in a business\'s Details.</div>'}</div>`;
  }

  async function viewWorkspace(params) {
    const id = params.get('id');
    let w;
    const load = async () => { w = await api(`/api/workspaces/${id}`); };
    const draw = () => {
      const L = w.lead;
      const step = STAGES.indexOf(w.status);
      const mats = (role) => w.materials.filter((m) => m.role === role);
      const p = w.plan;
      const busy = w.status === 'Building';
      $view.innerHTML = `
        <div class="page-head"><div><h1>${esc(L.name)}</h1><p>${esc([L.category, L.address, L.email, L.phone].filter(Boolean).join(' · '))}</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-x="details">Business details and menu</button><a class="btn" href="#workspaces">All workspaces</a><button class="btn" data-x="reset" style="color:var(--bad, #b42318)">Reset test activity</button></div></div>
        <div class="ws-steps">${STAGES.map((s, i) => `<span class="${i < step ? 'done' : i === step ? 'on' : ''}">${i + 1}. ${s}</span>`).join('')}</div>

        <div class="grid g2" style="align-items:start">
          <div class="grid">
            <div class="panel"><h3>What the client wants</h3>
              ${w.briefs[0] ? `<div class="small" style="margin:6px 0">${Object.entries(w.briefs[0]).filter(([k, v]) => v && (Array.isArray(v) ? v.length : String(v).trim()) && !['business', 'at'].includes(k)).map(([k, v]) => `<div><b>${esc(k.replace(/_/g, ' '))}:</b> ${esc(Array.isArray(v) ? v.join(', ') : v)}</div>`).join('')}</div>` : '<p class="muted small">Nothing from the client yet. When they answer the questions, it appears here.</p>'}
              <details ${w.mail.length ? '' : 'hidden'}><summary class="small">All emails with the client (${w.mail.length})</summary>${w.mail.map((m) => `<div class="ws-mail ${m.who === 'Client' ? 'in' : ''}"><b>${m.who === 'Client' ? 'Client' : 'Us'}</b> <span class="muted small">${fmt(m.at)}</span><pre class="out">${esc(m.text)}</pre></div>`).join('')}</details>
              <label for="ws-notes" style="margin-top:10px">Other wishes (from a call, a visit, a message on another app)</label><textarea id="ws-notes" style="min-height:70px">${esc(w.wishes.notes || '')}</textarea>
            </div>

            <div class="panel"><h3>What to make</h3>
              ${Object.entries(DELIV).map(([k, label]) => `<label style="display:block;margin:4px 0"><input type="checkbox" data-d="${k}" ${w.deliverables[k] ? 'checked' : ''}> ${label}</label>`).join('')}
              <h3 style="margin-top:12px">Their colours and style</h3>
              <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${[0, 1, 2].map((i) => `<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-usecol="${i}" ${w.wishes.colors?.[i] ? 'checked' : ''}><input type="color" data-col="${i}" value="${esc(w.wishes.colors?.[i] || ['#c8102e', '#1d1d1b', '#f2c14e'][i])}"> ${['Main colour', 'Background', 'Second colour'][i]}</label>`).join('')}</div>
              <div class="grid g2" style="margin-top:8px"><div><label for="ws-style">Background style</label><select id="ws-style" style="width:100%"><option value="">Let Liva choose</option>${['dark', 'rich', 'bold', 'cream'].map((s) => `<option ${w.wishes.style === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
              <div><label for="ws-fonts">Fonts</label><select id="ws-fonts" style="width:100%"><option value="">Let Liva choose</option>${w.fonts.map((f) => `<option value="${f.key}" ${w.wishes.fonts === f.key ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}</select></div></div>
              <button class="btn primary" data-x="save" style="margin-top:12px" ${busy ? 'disabled' : ''}>Save</button>
            </div>

            <div class="panel"><h3>Photos from the client</h3>
              <p class="muted small">Menu dishes (name each photo after its dish), interior, seating and patio, outside. Only photos the client gave or agreed to.</p>
              ${Object.entries(w.roles).filter(([k]) => !['video'].includes(k)).map(([role, label]) => `<div style="margin:8px 0"><b class="small">${label} (${mats(role).length})</b><div class="photo-grid mini">${mats(role).map((m) => `<figure><img src="${esc(m.src)}" alt=""><figcaption>${esc(m.alt || '')}</figcaption></figure>`).join('')}</div></div>`).join('')}
              <form id="ws-up" class="grid g2" style="margin-top:8px">
                <div><label for="ws-role">This is</label><select id="ws-role" style="width:100%">${Object.entries(w.roles).filter(([k]) => k !== 'video').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
                <div><label for="ws-alt">Dish name or what it shows</label><input type="text" id="ws-alt" style="width:100%"></div>
                <div><label for="ws-file">Image files</label><input type="file" id="ws-file" accept="image/*" multiple></div>
                <div><label for="ws-src">From</label><input type="text" id="ws-src" style="width:100%" value="Sent by the owner"></div>
                <button class="btn" type="submit">Add photos</button>
              </form>
            </div>
          </div>

          <div class="grid">
            <div class="panel"><h3>Arturs's plan</h3>
              ${p ? `<p class="small">${esc(p.summary)}</p>
                <div class="ws-plan">${p.order.map((k, i) => { const custom = p.custom.find((s) => s.id === k); return `<div class="ws-sec"><input type="checkbox" data-show="${k}" ${p.hidden.includes(k) ? '' : 'checked'}> <span>${esc(custom ? `${custom.title} (new: ${custom.kind})` : w.sectionNames[k] || k)}</span><span class="ws-arrows"><button class="btn small" data-up="${i}" ${i ? '' : 'disabled'}>↑</button><button class="btn small" data-down="${i}" ${i < p.order.length - 1 ? '' : 'disabled'}>↓</button></span></div>${custom && custom.text ? `<div class="small muted" style="margin:-2px 0 6px 28px">${esc(custom.text.slice(0, 160))}</div>` : ''}`; }).join('')}</div>
                ${p.questions.length ? `<div class="notice small" style="margin-top:8px"><b>Still to ask the client:</b> ${p.questions.map(esc).join(' · ')}</div>` : ''}
                <details style="margin-top:8px"><summary class="small">Add a section of your own</summary><div class="grid g2"><div><label>Title</label><input type="text" id="ws-ctitle" style="width:100%"></div><div><label>Kind</label><select id="ws-ckind" style="width:100%"><option value="text">Text</option><option value="list">List</option><option value="faq">Questions and answers</option><option value="gallery">Photo gallery</option></select></div></div><label>Text, or one item per line as "Title | text"</label><textarea id="ws-ctext" style="min-height:70px"></textarea><button class="btn small" data-x="addsec" style="margin-top:6px">Add section</button></details>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn" data-x="saveplan" ${busy ? 'disabled' : ''}>Save plan</button><button class="btn" data-x="plan" ${busy ? 'disabled' : ''}>Ask Arturs for a new plan</button><button class="btn good" data-x="approve" ${busy ? 'disabled' : ''}>${w.previews ? 'Approve and build again' : 'Approve and build'}</button></div>`
              : `<p class="muted small">Arturs reads all their emails, your notes, the photos and the menu, and suggests which sections to keep, drop and add.</p><button class="btn primary" data-x="plan">Ask Arturs for a plan</button>`}
              ${busy ? '<div class="notice" style="margin-top:10px">Arturs is building it now. This page updates by itself.</div>' : ''}
            </div>

            ${w.previews ? `<div class="panel"><h3>Review</h3>
              <div class="actions" style="display:flex;gap:8px;flex-wrap:wrap">${w.previews.website ? link(w.previews.website, 'Website') : ''} ${w.previews.landing ? link(w.previews.landing, 'Landing page') : ''} ${w.previews.menu ? link(w.previews.menu, 'QR menu') : ''}</div>
              ${w.deliverables.qrmenu ? `<div style="display:flex;gap:16px;align-items:center;margin-top:12px"><img src="/api/workspaces/${w.id}/qr.svg" alt="QR code for the menu" style="width:130px;height:130px;background:#fff;padding:6px;border-radius:8px"><div class="small">The QR code opens the menu${w.status === 'Published' ? '' : ' (it works once published)'}.<br><a href="/api/workspaces/${w.id}/qr.svg" download="qr-menu.svg">Download</a> · <a href="#" data-x="tables">Codes for each table</a></div></div>` : ''}
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn" data-x="final">Send to Claude for the final touch</button><button class="btn primary" data-x="publish">Publish for the business</button></div>
              ${w.publicUrls ? `<div class="notice" style="margin-top:10px">Online: ${Object.values(w.publicUrls).filter(Boolean).map((u) => link(u, u)).join('<br>')}</div>` : ''}
              ${w.handoff ? `<details style="margin-top:10px"><summary class="small">The summary for Claude</summary><pre class="out">${esc(w.handoff)}</pre></details>` : ''}
            </div>` : ''}

            <div class="panel"><h3>Talk it through</h3>
              <div class="ws-chat">${w.messages.map((m) => `<div class="msg ${m.who === 'Boss' ? 'user' : 'assistant'}"${m.who === 'Client' ? ' style="background:#fff2d6"' : ''}><b class="small">${esc(m.who === 'Client' ? 'Client (from their login)' : m.who)}</b> <span class="muted small">${fmt(m.at)}${m.audience === 'client' && m.who !== 'Client' ? ' · client sees this' : ''}</span><div>${esc(m.text)}</div></div>`).join('')}</div>
              <form id="ws-say" style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><input type="text" id="ws-msg" style="flex:1;min-width:220px" placeholder="Tell Arturs what to change; he uses it in the next plan and build"><label class="small" style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="ws-toclient"> Client sees this</label><button class="btn primary">Send</button></form>
              ${w.tasks.length ? `<div class="small muted" style="margin-top:8px">${w.tasks.map((t) => `<a href="#" data-task="${esc(t.task_id)}">${esc(t.task_id)}</a> ${badge(t.status)}`).join(' ')}</div>` : ''}
            </div>

            <div class="panel"><h3>Client login</h3><div id="ws-client" class="small muted">Loading…</div></div>
            <div class="panel"><h3>Plan and payment</h3><div id="ws-plan" class="small muted">Loading…</div></div>
          </div>
        </div>`;
      wireTasks();
      const x = (name, fn) => $view.querySelectorAll(`[data-x="${name}"]`).forEach((b) => (b.onclick = (e) => { e.preventDefault(); fn(b); }));
      const settings = () => ({
        deliverables: Object.fromEntries([...$view.querySelectorAll('[data-d]')].map((i) => [i.dataset.d, i.checked])),
        wishes: { colors: [0, 1, 2].filter((i) => $view.querySelector(`[data-usecol="${i}"]`).checked).map((i) => $view.querySelector(`[data-col="${i}"]`).value), style: document.getElementById('ws-style').value, fonts: document.getElementById('ws-fonts').value, notes: document.getElementById('ws-notes').value },
      });
      const refresh = async () => { await load(); draw(); };
      x('details', () => openDetails(L.id, refresh));
      x('save', () => run(() => api(`/api/workspaces/${id}`, { method: 'PUT', body: settings() }), 'Saved', refresh));
      x('plan', async (b) => { b.disabled = true; b.textContent = 'Arturs is reading everything…'; await api(`/api/workspaces/${id}`, { method: 'PUT', body: settings() }).catch(() => {}); run(() => post(`/api/workspaces/${id}/plan`), 'Plan ready', refresh); });
      const planNow = () => JSON.parse(JSON.stringify(w.plan));
      const savePlan = (plan, msg = 'Plan saved') => run(() => api(`/api/workspaces/${id}`, { method: 'PUT', body: { plan } }), msg, refresh);
      $view.querySelectorAll('[data-up],[data-down]').forEach((b) => (b.onclick = () => { const plan = planNow(); const i = Number(b.dataset.up ?? b.dataset.down); const j = b.dataset.up ? i - 1 : i + 1; [plan.order[i], plan.order[j]] = [plan.order[j], plan.order[i]]; savePlan(plan, 'Moved'); }));
      x('saveplan', () => { const plan = planNow(); plan.hidden = [...$view.querySelectorAll('[data-show]')].filter((c) => !c.checked).map((c) => c.dataset.show); savePlan(plan); });
      x('addsec', () => {
        const plan = planNow();
        const kind = document.getElementById('ws-ckind').value;
        const text = document.getElementById('ws-ctext').value;
        const lines = text.split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((l) => l[0]);
        plan.custom.push({ title: document.getElementById('ws-ctitle').value, kind, text: ['list', 'faq'].includes(kind) ? '' : text, items: ['list', 'faq'].includes(kind) ? lines.map(([t, d = '']) => ({ title: t, text: d })) : [] });
        savePlan(plan, 'Section added');
      });
      x('approve', () => confirm('Approve this plan? Arturs builds it now.') && run(async () => { await api(`/api/workspaces/${id}`, { method: 'PUT', body: settings() }); return post(`/api/workspaces/${id}/approve`); }, (t) => `${t.task_id}: Arturs is building it`, async () => { await refresh(); const timer = setInterval(async () => { if (parseHash().view !== 'workspace') return clearInterval(timer); await load(); if (w.status !== 'Building') { clearInterval(timer); draw(); toast('Built. Have a look.'); } }, 6000); }));
      x('final', () => run(() => post(`/api/workspaces/${id}/final`), 'Summary ready: copy it into Claude', async (r) => { await navigator.clipboard.writeText(r.text).catch(() => {}); await refresh(); }));
      x('publish', () => confirm(`Publish for ${L.name}? The demo notice goes and bookings${w.deliverables.ordering ? ' and orders' : ''} become real. The "your website is finished" email then waits in Approvals for you.`) && run(() => post(`/api/workspaces/${id}/publish`), 'Published. The finished email waits in Approvals.', refresh));
      x('reset', async () => {
        try {
          const r = await api(`/api/workspaces/${id}/reset`);
          const list = [r.login ? 'the client login' : '', r.messages ? `${r.messages} messages in this workspace` : '', r.photos ? `${r.photos} photos the client uploaded` : '', r.details.length ? `the client's ${r.details.join(', ')}` : '', r.emails ? `${r.emails} emails with this business` : ''].filter(Boolean);
          const typed = prompt(`Reset ${r.business} after testing?\n\nThis clears: ${list.join('; ') || 'nothing yet'}.\nThe website stays, with our words, menu, photos and contact details back. This cannot be undone.\n\nType RESET to confirm.`);
          if (typed === null) return;
          await post(`/api/workspaces/${id}/reset`, { confirm: typed.trim() });
          toast('Reset done'); refresh();
        } catch (err) { toast(err.message); }
      });
      x('tables', () => { const n = Number(prompt('How many tables?', '10')); if (!n) return; const win = window.open('', '_blank'); win.document.write(`<title>QR codes</title><style>body{font-family:sans-serif;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding:20px}div{text-align:center;border:1px dashed #999;padding:12px}img{width:160px}</style>${Array.from({ length: Math.min(n, 60) }, (_, i) => `<div><img src="/api/workspaces/${id}/qr.svg?t=${i + 1}"><br><b>${esc(L.name)}</b><br>Table ${i + 1}</div>`).join('')}`); });
      document.getElementById('ws-say').onsubmit = (e) => { e.preventDefault(); const t = document.getElementById('ws-msg').value.trim(); const toClient = document.getElementById('ws-toclient').checked; if (t) run(() => post(`/api/workspaces/${id}/message`, { text: t, toClient }), toClient ? 'Sent to the client and Arturs' : 'Noted for Arturs', refresh); };
      // The client's own login: only their project, drafts with our watermark, and this conversation.
      const clientBox = async (fresh = null) => {
        const box = document.getElementById('ws-client');
        if (!box) return;
        const got = await api(`/api/workspaces/${id}/client-login`).catch(() => null);
        const info = got?.login || null;
        const portal = `${location.origin}/client`;
        const emailNow = info?.email || got?.suggestedEmail || '';
        box.className = 'small';
        box.innerHTML = `${fresh ? `<div class="notice">The login for ${esc(L.name)}. The password is shown only now.<br>Address: <b>${esc(portal)}</b><br>Email: <b>${esc(fresh.email)}</b><br>Password: <b>${esc(fresh.password)}</b><br>${fresh.emailed ? `<div style="margin-top:6px;color:#1d6b43"><b>${fresh.emailed.held ? `Demo mode: the email to ${esc(fresh.email)} was held, not sent.` : fresh.emailed.test ? `Emailed in test mode: it went to your own inbox, not to ${esc(fresh.email)}.` : `Emailed to ${esc(fresh.emailed.to)}.`}</b></div>` : fresh.emailError ? `<div style="margin-top:6px;color:#b42318"><b>Not emailed:</b> ${esc(fresh.emailError)} Copy it and send it yourself.</div>` : ''}<button class="btn small" data-c="copy" style="margin-top:6px">Copy all three</button></div>` : ''}
          ${info?.profile ? (() => { const pf = info.profile, co = pf.company || {}; return `<div class="notice" style="background:#f3f9fc;border-color:#cfe3ee"><b>${esc(pf.fullName)}</b>, ${esc(pf.role.toLowerCase())} · prefers ${esc({ email: 'email', phone: 'a phone call', whatsapp: 'WhatsApp' }[pf.preferred] || pf.preferred)} · ${esc(pf.language)}<br>${esc([pf.phone, pf.contactEmail].filter(Boolean).join(' · ') || 'no phone or other email given')}<br><span class="muted">${esc([co.legalName, co.regNumber && `reg. ${co.regNumber}`, [co.street, co.city, co.postcode, co.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'No company details yet')}</span></div>`; })() : info ? '<p class="muted">The client has not set up their profile yet.</p>' : ''}
          ${info ? `<p>Signs in with <b>${esc(info.email || info.username)}</b> · ${info.on ? 'on' : '<b>turned off</b>'} · ${info.last_login ? `last signed in ${fmt(info.last_login)}` : 'not signed in yet'}</p>` : '<p class="muted">They sign in at /client with their email and a password from you. They see this project only: the work, the drafts, their contact details and this conversation.</p>'}
          <label for="ws-cl-email" style="display:block;margin:6px 0 4px;font-weight:600">Client's email for signing in</label>
          <input id="ws-cl-email" type="email" value="${esc(emailNow)}" placeholder="owner@business.lv" style="width:100%;max-width:340px;font:inherit;padding:7px;border:1px solid #cfd6e0;border-radius:8px;margin-bottom:8px">
          <label class="small" style="display:flex;gap:6px;align-items:center;margin:0 0 8px"><input type="checkbox" id="ws-cl-send" checked> Email the login to the client</label>
          <button class="btn small" data-c="asclient" style="margin:0 0 8px">Open as the client ↗</button>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" data-c="make">${info ? 'New password' : 'Create client login'}</button>${info ? `<button class="btn small" data-c="email">Save email</button><button class="btn small" data-c="toggle">${info.on ? 'Turn off' : 'Turn on'}</button>` : ''}</div>`;
        const c = (n, fn) => box.querySelectorAll(`[data-c="${n}"]`).forEach((b) => (b.onclick = fn));
        const typed = () => document.getElementById('ws-cl-email').value.trim();
        c('make', async () => { if (info && !confirm('Make a new password? The old one stops working.')) return; try { clientBox(await post(`/api/workspaces/${id}/client-login`, { email: typed(), send: document.getElementById('ws-cl-send').checked })); } catch (err) { toast(err.message); } });
        // See this workspace exactly as the client does, in a new tab, without their password.
        c('asclient', async () => { const tab = window.open('about:blank', '_blank'); try { await post(`/api/workspaces/${id}/view-as-client`); if (tab) tab.location = '/client'; else location.href = '/client'; } catch (err) { if (tab) tab.close(); toast(err.message); } });
        c('email', async () => { try { await api(`/api/workspaces/${id}/client-login`, { method: 'PUT', body: { email: typed() } }); toast('Email saved'); clientBox(); } catch (err) { toast(err.message); } });
        c('toggle', async () => { try { await api(`/api/workspaces/${id}/client-login`, { method: 'PUT', body: { on: !info.on } }); clientBox(); } catch (err) { toast(err.message); } });
        c('copy', async () => { await navigator.clipboard.writeText(`Your project at OpenSign AI\n${portal}\nEmail: ${fresh.email}\nPassword: ${fresh.password}`).catch(() => {}); toast('Copied'); });
      };
      clientBox();
      // The client's plan and quotes: confirm a plan (active once paid), and write quotes for one-time projects.
      const planBox = async () => {
        const box = document.getElementById('ws-plan');
        if (!box) return;
        const d = await api(`/api/workspaces/${id}/plans`).catch(() => null);
        if (!d) return;
        const cur = d.current, eur = (n) => `€${Number(n).toFixed(2)}`;
        box.className = 'small';
        box.innerHTML = `${cur ? `<p>${badge(d.statuses[cur.status])} <b>${esc(d.plans[cur.id].name)}</b>, ${eur(d.plans[cur.id].price)} a month · since ${fmt(cur.since)}</p>` : '<p class="muted">No plan chosen yet. The client chooses one under Plans and payment, or you set one here.</p>'}
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><select id="pl-plan">${Object.entries(d.plans).map(([k, p]) => `<option value="${k}" ${cur?.id === k ? 'selected' : ''}>${esc(p.name)} · ${eur(p.price)}</option>`).join('')}</select>
            <button class="btn small good" data-pl="active">Mark active (paid)</button>${cur && cur.status !== 'cancelled' ? '<button class="btn small" data-pl="cancelled">Cancel plan</button>' : ''}</div>
          <p class="muted" style="margin:6px 0 0">Payments are not connected yet: mark a plan active once the client has paid.</p>
          ${d.quotes.length ? `<h4 style="margin:12px 0 4px">One-time projects</h4>${d.quotes.map((q) => `<div style="border-top:1px solid var(--line,#eef1f5);padding:8px 0">
            <div>${badge(q.status)} ${esc(q.needs)}${q.budget ? ` · budget ${esc(q.budget)}` : ''}${q.deadline ? ` · by ${esc(q.deadline)}` : ''}</div>
            ${q.price ? `<div style="margin-top:4px"><b>${eur(q.price)}</b>: ${esc(q.description)}</div>` : ''}
            ${['requested', 'quoted'].includes(q.status) ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><input data-qp="${q.id}" inputmode="decimal" placeholder="Price €" value="${q.price ?? ''}" style="width:90px"><input data-qd="${q.id}" placeholder="What the price includes" value="${esc(q.description || '')}" style="flex:1;min-width:180px"><button class="btn small primary" data-qs="${q.id}">${q.status === 'quoted' ? 'Update quote' : 'Send quote'}</button></div>` : ''}
          </div>`).join('')}` : ''}`;
        box.querySelectorAll('[data-pl]').forEach((b) => (b.onclick = async () => { try { await api(`/api/workspaces/${id}/plan`, { method: 'PUT', body: { planId: document.getElementById('pl-plan').value, status: b.dataset.pl } }); toast('Plan updated'); planBox(); } catch (err) { toast(err.message); } }));
        box.querySelectorAll('[data-qs]').forEach((b) => (b.onclick = async () => { const q = b.dataset.qs; try { await post(`/api/workspaces/${id}/quotes/${q}`, { price: box.querySelector(`[data-qp="${q}"]`).value, description: box.querySelector(`[data-qd="${q}"]`).value }); toast('Quote sent to the client'); planBox(); } catch (err) { toast(err.message); } }));
      };
      planBox();
      document.getElementById('ws-up').onsubmit = async (e) => {
        e.preventDefault();
        const files = [...document.getElementById('ws-file').files];
        if (!files.length) return toast('Choose image files.');
        try {
          for (const f of files) await post('/api/photos', { leadId: L.id, role: document.getElementById('ws-role').value, alt: document.getElementById('ws-alt').value || f.name.replace(/\.[a-z]+$/i, '').replace(/[-_]/g, ' '), source: document.getElementById('ws-src').value || 'Sent by the owner', licence: 'Permission from the owner', dataUrl: await shrink(f) });
          toast('Added'); refresh();
        } catch (err) { toast(err.message); }
      };
    };
    await load();
    draw();
  }

  // ---------- Orders from QR menus ----------
  async function viewOrders() {
    const render = async () => {
      const list = await api('/api/orders');
      if (parseHash().view !== 'orders') return;
      const next = { New: 'Preparing', Preparing: 'Ready', Ready: 'Done' };
      $view.innerHTML = `<div class="page-head"><div><h1>Orders</h1><p>Orders from clients' QR menus, newest first. Updates every 10 seconds.</p></div></div>
        <div class="grid g3">${list.map((o) => `<div class="panel"><div class="proj-head"><div><b>#${esc(o.number)} · ${esc(o.client_slug)}</b><div class="small muted">${fmt(o.created_at)} · ${o.place === 'table' ? `Table ${esc(o.table_no || '?')}` : 'Pickup'} · ${esc(o.name)} ${esc(o.contact || '')}</div></div>${badge(o.status)}</div>
          <ul class="small" style="padding-left:18px">${o.items.map((i) => `<li>${i.q} × ${esc(i.name)} <span class="muted">€${(i.q * i.price).toFixed(2)}</span></li>`).join('')}</ul>
          ${o.note ? `<div class="small"><b>Note:</b> ${esc(o.note)}</div>` : ''}<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><b>€${Number(o.total).toFixed(2)}</b>
          <span>${next[o.status] ? `<button class="btn small primary" data-o="${o.id}" data-s="${next[o.status]}">${next[o.status]}</button>` : ''}${['New', 'Preparing'].includes(o.status) ? ` <button class="btn small danger" data-o="${o.id}" data-s="Cancelled">Cancel</button>` : ''}</span></div></div>`).join('') || '<div class="panel empty">No orders yet.</div>'}</div>`;
      $view.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => run(() => post(`/api/orders/${b.dataset.o}/status`, { status: b.dataset.s }), b.dataset.s, render)));
    };
    await render();
    live(render, 10000);
  }

  // ---------- Websites ----------
  async function viewWebsites() {
    const state = { q: '', show: '' };
    let all = [];
    const card = (w) => {
      const lk = w.look;
      const sw = lk ? ['bg', 'bg2', 'ink', 'accent', 'accent2'].map((k) => `<span class="sw" style="background:${esc(lk.colors[k])}" title="${k} ${esc(lk.colors[k])}"></span>`).join('') : '';
      return `<article class="panel site-card" data-w="${w.id}">
        <a class="site-shot" href="${esc(w.path)}" target="_blank" style="${lk?.hero ? `background-image:url('${esc(lk.hero)}?w=700&q=70&auto=format')` : ''}">
          ${lk ? `<span class="site-name" style="font-family:'${esc(lk.fonts.display)}',serif;color:${esc(lk.colors.ink)};background:${esc(lk.colors.bg)}cc">${esc(w.name)}</span>` : `<span class="site-name">${esc(w.name)}</span>`}
        </a>
        <div class="site-meta"><div><b>${esc(w.name)}</b> ${badge(w.state)}<div class="small muted">${esc(w.kind)} · ${lk ? `${esc(lk.fonts.display)} and ${esc(lk.fonts.body)} · ${esc(lk.mood)} · ${esc(lk.particles)}` : 'older simple page'}</div></div><div class="swatches">${sw}</div></div>
        <div class="small muted">${esc(w.email || '')}${w.lead_status ? ` · ${esc(w.lead_status)}` : ''}${w.bookings ? ` · <a href="#bookings?site=${esc(w.slug)}">${w.bookings} booking(s)</a>` : ''} · made ${fmt(w.created_at)}${w.edited_at ? `, edited ${fmt(w.edited_at)}` : ''}</div>
        <div class="actions"><a class="btn small" href="${esc(w.path)}" target="_blank">Open</a><button class="btn small primary" data-a="edit">Edit</button>${w.lead_id ? '<button class="btn small" data-a="details">Details and photos</button>' : ''}${w.template === 'simple' && w.lead_id ? '<button class="btn small" data-a="upgrade">Build the new website</button>' : ''}
          ${w.status === 'draft' ? '<button class="btn small good" data-a="approve">Approve</button>' : w.status === 'offline' ? '<button class="btn small" data-a="online">Put online</button>' : w.online ? '<button class="btn small" data-a="copy">Copy address</button><button class="btn small danger" data-a="offline">Take offline</button>' : ''}</div>
      </article>`;
    };
    const draw = () => {
      const list = all.filter((w) => (!state.show || w.state === state.show) && (!state.q || `${w.name} ${w.slug}`.toLowerCase().includes(state.q.toLowerCase())));
      document.getElementById('ws-tiles').innerHTML = tiles([['Websites made', all.length], ['Online', all.filter((w) => w.online).length], ['Waiting for approval', all.filter((w) => w.status === 'draft').length], ['Bookings', all.reduce((s, w) => s + w.bookings, 0)]]);
      const body = document.getElementById('ws-body');
      body.innerHTML = list.map(card).join('') || '<div class="panel empty">No websites match.</div>';
      body.querySelectorAll('[data-w]').forEach((el) => {
        const w = all.find((x) => String(x.id) === el.dataset.w);
        const on = (a, fn) => { const b = el.querySelector(`[data-a="${a}"]`); if (b) b.onclick = fn; };
        on('edit', () => editWebsite(w, load));
        on('details', () => openDetails(w.lead_id, load));
        on('copy', () => navigator.clipboard.writeText(w.url).then(() => toast('Copied')));
        on('approve', () => run(() => post(`/api/outputs/${w.id}/decide`, { action: 'approve' }), (r) => (r.created ? `Approved. Next: ${r.created.task_id} for ${r.created.agent}` : 'Approved and online'), load));
        on('offline', () => confirm(`Take ${w.name} offline? Visitors will no longer see it.`) && run(() => post(`/api/websites/${w.id}/offline`), 'Offline', load));
        on('online', () => run(() => post(`/api/websites/${w.id}/online`), 'Online', load));
        on('upgrade', () => { toast('Arturs is building it. This takes about a minute.'); run(() => post(`/api/websites/${w.id}/rebuild`, {}), 'Built with the new template', load); });
      });
    };
    const load = async () => { all = await api('/api/websites'); if (parseHash().view === 'websites') draw(); };
    $view.innerHTML = `
      <div class="page-head"><div><h1>Websites</h1><p>Every website the agency has made, each with its own look. Open, edit, or rebuild with a new look, new photos or new words.</p></div><div style="display:flex;gap:8px"><a class="btn" href="#photos">Photos</a><a class="btn" href="#ledger?tab=websites">Google Sheet</a></div></div>
      <div id="ws-tiles"></div>
      <div class="toolbar"><input type="text" id="ws-q" placeholder="Search by name" style="min-width:200px"><select id="ws-show"><option value="">All</option><option>Waiting for approval</option><option>New version waiting</option><option>Online</option><option>Offline</option></select></div>
      <div class="site-grid" id="ws-body"></div>`;
    document.getElementById('ws-q').oninput = (e) => { state.q = e.target.value; draw(); };
    document.getElementById('ws-show').oninput = (e) => { state.show = e.target.value; draw(); };
    await load();
    live(load, 20000);
  }

  // ---------- Photos ----------
  // Resize in the browser before upload, so a phone photo becomes a sensible web image.
  const shrink = (file) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1800 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.84));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error('That file is not an image.'));
    img.src = URL.createObjectURL(file);
  });
  const GROUP_NAMES = { coffee: 'Cafes', bakery: 'Bakeries', restaurant: 'Restaurants', fastfood: 'Pizza, grill, street food', bar: 'Bars and pubs', dessert: 'Desserts and pastry', beauty: 'Hair and beauty', florist: 'Florists', fitness: 'Fitness', health: 'Dentists and opticians', repair: 'Car and bike repair', shop: 'Shops', pet: 'Pets and vets', hotel: 'Guest houses', tattoo: 'Tattoo' };

  async function viewPhotos(params) {
    const group = params.get('group') || '';
    const leadId = params.get('lead') || '';
    const r = await api(`/api/photos?${new URLSearchParams({ ...(group ? { group } : {}), ...(leadId ? { lead: leadId } : {}) })}`);
    const leads = leadId || !group ? await api('/api/leads?limit=2000') : [];
    const lead = leadId ? leads.find((l) => String(l.id) === leadId) : null;
    const pic = (p, extra = '') => `<figure${p.hidden ? ' class="is-hidden"' : ''}><a href="${esc(p.src)}${/unsplash/.test(p.src) ? '?w=1600' : ''}" target="_blank"><img src="${esc(p.src)}${/unsplash/.test(p.src) ? '?w=400&q=60&auto=format' : ''}" alt="${esc(p.alt || p.subject || '')}" loading="lazy"></a><figcaption>${p.opening ? '<b>Opening shot</b> · ' : p.role === 'hero' ? '<b>Opening shot</b> · ' : ''}${esc(p.subject || p.alt || '')}${p.by ? ` · ${esc(p.by)}` : ''}${p.lead_name ? ` · <b>${esc(p.lead_name)}</b>` : p.group_key ? ` · ${esc(GROUP_NAMES[p.group_key] || p.group_key)}` : ''}</figcaption>${extra}</figure>`;
    $view.innerHTML = `
      <div class="page-head"><div><h1>Photos</h1><p>The photos the agents use. A business's own photos come first, then the ones you add for a kind of business, then the free library (Unsplash, every photographer credited on the site).</p></div></div>
      <div class="toolbar"><div class="seg" style="flex-wrap:wrap">${['', ...r.groups].map((g) => `<button data-g="${g}" class="${g === group && !leadId ? 'on' : ''}">${g ? esc(GROUP_NAMES[g] || g) : 'Added by you'}</button>`).join('')}</div></div>
      <form class="panel" id="ph-form" style="margin-bottom:14px">
        <h3>Add a photo</h3>
        <p class="muted small">Use a business's own photos only with the owner's permission, or photos you are free to use. Say where each one comes from.</p>
        <div class="grid g2">
          <div><label for="ph-for">For</label><select id="ph-for" style="width:100%"><option value="">A kind of business…</option>${r.groups.map((g) => `<option value="g:${g}" ${g === group ? 'selected' : ''}>All ${esc((GROUP_NAMES[g] || g).toLowerCase())}</option>`).join('')}${leads.map((l) => `<option value="l:${l.id}" ${String(l.id) === leadId ? 'selected' : ''}>${esc(l.name)}${l.address ? ` (${esc(l.address)})` : ''}</option>`).join('')}</select></div>
          <div><label for="ph-role">Use it as</label><select id="ph-role" style="width:100%"><option value="photo">A photo on the page</option><option value="hero">The opening shot</option><option value="video">The opening video (address of an .mp4 file)</option></select></div>
          <div><label for="ph-file">Image file</label><input type="file" id="ph-file" accept="image/*" multiple></div>
          <div><label for="ph-url">or an image address (https)</label><input type="text" id="ph-url" style="width:100%" placeholder="https://"></div>
          <div><label for="ph-source">Where it comes from</label><input type="text" id="ph-source" style="width:100%" placeholder="Sent by the owner, or the page address" required></div>
          <div><label for="ph-licence">Permission</label><input type="text" id="ph-licence" style="width:100%" value="Permission from the owner"></div>
          <div style="grid-column:1/-1"><label for="ph-alt">What it shows</label><input type="text" id="ph-alt" style="width:100%" placeholder="Flat white on the window table"></div>
        </div>
        <button class="btn primary" type="submit" style="margin-top:12px">Add photo</button>
      </form>
      ${lead ? `<div class="notice">Showing photos of <b>${esc(lead.name)}</b>. <a href="#" id="ph-details">Business details</a></div>` : ''}
      <h2 style="margin:6px 0 10px">Opening videos (${r.videos.length})</h2>
      <p class="muted small" style="margin-top:-4px">Free Pexels clips. Each site gets one that suits it (for restaurants, by cuisine: pizza, burgers, sushi, kebab, pasta, steak). Hover to play.</p>
      <div class="photo-grid">${r.videos.map((v) => `<figure><video src="${esc(v.src)}" poster="${esc(v.poster)}" muted loop playsinline preload="none"></video><figcaption>${esc(v.subject)} · ${esc(v.by)} · ${v.seconds}s</figcaption><button class="btn small" data-hide="${esc(v.id)}">Don't use</button></figure>`).join('')}</div>
      ${r.library ? `<h2 style="margin:6px 0 10px">Opening-shot candidates (${r.library.heroes.length})</h2><div class="photo-grid">${r.library.heroes.map((p) => pic(p, `<button class="btn small" data-hide="${esc(p.id)}">Don't use</button>`)).join('')}</div>
        <h2 style="margin:16px 0 10px">Library photos (${r.library.photos.length})</h2><div class="photo-grid">${r.library.photos.map((p) => pic(p, `<button class="btn small" data-hide="${esc(p.id)}">Don't use</button>`)).join('')}</div>` : ''}
      <h2 style="margin:16px 0 10px">Added by you (${r.added.length})</h2>
      <div class="photo-grid">${r.added.map((p) => pic(p, `<button class="btn small danger" data-del="${p.id}">Remove</button>`)).join('') || '<div class="panel empty">None yet.</div>'}</div>`;
    $view.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => (location.hash = b.dataset.g ? `#photos?group=${b.dataset.g}` : '#photos')));
    $view.querySelectorAll('.photo-grid video').forEach((v) => { v.onmouseenter = () => v.play().catch(() => {}); v.onmouseleave = () => v.pause(); });
    const d = document.getElementById('ph-details');
    if (d) d.onclick = (e) => { e.preventDefault(); openDetails(lead.id, () => viewPhotos(params)); };
    $view.querySelectorAll('[data-hide]').forEach((b) => (b.onclick = () => run(() => post(`/api/photos/library/${b.dataset.hide}`, { hide: true }), 'The agents will not use it', () => viewPhotos(params))));
    $view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => confirm('Remove this photo? Websites already built keep showing it until rebuilt.') && run(() => api(`/api/photos/${b.dataset.del}`, { method: 'DELETE' }), 'Removed', () => viewPhotos(params))));
    document.getElementById('ph-form').onsubmit = async (e) => {
      e.preventDefault();
      const target = document.getElementById('ph-for').value;
      if (!target) return toast('Choose a business or a kind of business.');
      const base = { [target.startsWith('l:') ? 'leadId' : 'group']: target.slice(2), role: document.getElementById('ph-role').value, source: document.getElementById('ph-source').value, licence: document.getElementById('ph-licence').value, alt: document.getElementById('ph-alt').value };
      const files = [...document.getElementById('ph-file').files];
      const url = document.getElementById('ph-url').value.trim();
      if (!files.length && !url) return toast('Choose an image file or give an address.');
      try {
        for (const f of files) await post('/api/photos', { ...base, dataUrl: await shrink(f) });
        if (url) await post('/api/photos', { ...base, url });
        toast('Added. The agents use it from the next website they build.');
        viewPhotos(params);
      } catch (err) { toast(err.message); }
    };
  }

  // ---------- Company mail ----------
  const BOX = { to_send: 'Made, not sent', sent: 'Sent', received: 'Received' };
  async function viewMail(params) {
    const box = BOX[params.get('box')] ? params.get('box') : 'to_send';
    const state = { q: '' };
    let data = { mail: [], status: {} };
    let sheetUrl = null;
    const open = new Set();
    const draw = () => {
      const s = data.status;
      const of = (b) => data.mail.filter((m) => m.box === b);
      document.getElementById('m-tiles').innerHTML = tiles([['Being written', of('to_send').filter((m) => m.output_status === 'writing').length], ['Made, not sent', of('to_send').filter((m) => m.output_status !== 'writing').length], ['Sent', of('sent').length], ['Received from clients', of('received').length]]);
      document.getElementById('m-note').innerHTML = s.problem ? `<div class="notice">Sending and receiving are off: ${esc(s.problem)}</div>` : !s.configured ? '<div class="notice">Sending and receiving are not set up here.</div>' : s.live === false ? '<div class="notice"><b>Test mode:</b> Send delivers to your own inbox, never to the client.</div>' : '';
      if (s.from) document.getElementById('m-note').insertAdjacentHTML('beforeend', `<div class="panel small" style="margin-bottom:14px">Company address: <b>${esc(s.from)}</b>${s.live ? '. Client emails go out from it, and replies to it appear here.' : ''}</div>`);
      document.querySelectorAll('[data-box]').forEach((b) => { b.classList.toggle('on', b.dataset.box === box); b.textContent = `${BOX[b.dataset.box]} (${of(b.dataset.box).length})`; });
      const list = of(box).filter((m) => !state.q || `${m.business} ${m.from} ${m.to} ${m.subject} ${m.body}`.toLowerCase().includes(state.q.toLowerCase()));
      document.getElementById('m-body').innerHTML = list.map((m) => `<div class="approval"><div class="head"><div><span class="badge s-Queued">${esc(m.kind)}</span> <b>${esc(m.business)}</b> ${badge(m.status)}
          <div>${esc(m.subject || '')}</div><div class="small muted">From ${esc(m.from || '-')} to ${esc(m.to || '-')} · ${fmt(m.at)}${m.task_id ? ` · <a href="#" data-task="${esc(m.task_id)}">${esc(m.task_id)}</a>` : ''}</div></div></div>
          <details data-k="${esc(m.id)}" ${open.has(m.id) || box === 'received' ? 'open' : ''}><summary class="small">Read</summary><pre class="out">${esc(m.body)}</pre></details>
          ${box === 'to_send' && m.output_status !== 'writing' ? `<div class="actions"><button class="btn small" data-edit="${esc(m.id)}">Edit</button>${m.output_status === 'draft' ? `<button class="btn small good" data-ok="${esc(m.id)}">Approve</button>` : m.send_to ? `<button class="btn small primary" data-send="${esc(m.id)}">Send</button>` : ''}${m.output_status === 'approved' ? `<button class="btn small" data-sent="${esc(m.id)}">I sent it myself</button>` : ''}</div>${m.problem ? `<div class="small muted">Can't be emailed: ${esc(m.problem)}</div>` : ''}` : ''}
          ${box === 'received' ? '<div class="small muted">Janis drafts an answer to each reply; it appears under To send.</div>' : ''}</div>`).join('') || `<div class="panel empty">${box === 'received' ? 'No client replies yet.' : box === 'sent' ? 'No emails sent yet.' : 'Nothing to send.'}</div>`;
      const find = (id) => data.mail.find((m) => m.id === id);
      wireTasks();
      $view.querySelectorAll('details[data-k]').forEach((d) => (d.ontoggle = () => (d.open ? open.add(d.dataset.k) : open.delete(d.dataset.k))));
      $view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => { const m = find(b.dataset.edit); editMessage(m.output_id, m.business, m.raw, load); }));
      $view.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => run(() => post(`/api/outputs/${find(b.dataset.ok).output_id}/decide`, { action: 'approve' }), 'Approved, ready to send', load)));
      $view.querySelectorAll('[data-send]').forEach((b) => (b.onclick = () => sendMail(find(b.dataset.send).output_id, find(b.dataset.send).send_to, load)));
      $view.querySelectorAll('[data-sent]').forEach((b) => (b.onclick = () => run(() => post(`/api/outputs/${find(b.dataset.sent).output_id}/decide`, { action: 'mark_sent' }), 'Marked as sent by you', load)));
    };
    const load = async () => { data = await api('/api/mail'); if (parseHash().view === 'mail') draw(); };
    $view.innerHTML = `
      <div class="page-head"><div><h1>Company mail</h1><p>Every email to businesses: being written, made and waiting, sent, and received from clients.</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="m-check">Check for replies now</button><a class="btn" href="#ledger?tab=mail">Mail sheet</a><a class="btn" id="m-sheet" target="_blank" hidden>Open in Google Sheets</a></div></div>
      <div id="m-note"></div><div id="m-tiles"></div>
      <div class="toolbar"><div class="seg">${Object.keys(BOX).map((b) => `<button data-box="${b}"></button>`).join('')}</div><input type="text" id="m-q" placeholder="Search mail" style="min-width:200px"></div>
      <div class="grid" id="m-body"></div>`;
    $view.querySelectorAll('[data-box]').forEach((b) => (b.onclick = () => (location.hash = `#mail?box=${b.dataset.box}`)));
    document.getElementById('m-q').oninput = (e) => { state.q = e.target.value; draw(); };
    document.getElementById('m-check').onclick = () => run(() => post('/api/mail/check'), (r) => (r.new ? `${r.new} new reply(ies). Janis is answering.` : 'No new replies'), load);
    await load();
    live(load, 15000);
    api('/api/sheet/mail').then((r) => { sheetUrl = r.url; const a = document.getElementById('m-sheet'); if (a && sheetUrl) { a.href = sheetUrl; a.hidden = false; } }).catch(() => {});
  }

  // ---------- Ledger (the Google Sheet) ----------
  const TABS = { ledger: 'Task ledger', projects: 'Projects', mail: 'Company mail', websites: 'Websites' };
  async function viewLedger(params) {
    const tab = TABS[params.get('tab')] ? params.get('tab') : 'ledger';
    $view.innerHTML = `<div class="page-head"><div><h1>Ledger</h1><p>Your Google Sheet, read live: tasks, projects with every shop, company mail and websites.</p></div><a class="btn primary" id="lg-open" target="_blank" hidden>Open in Google Sheets</a></div>
      <div class="toolbar"><div class="seg">${Object.entries(TABS).map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><span class="muted small" id="lg-n"></span></div>
      <div class="panel" style="padding:0;overflow:auto;max-height:72vh" id="lg"><div class="empty">Reading the sheet...</div></div>`;
    $view.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => (location.hash = `#ledger?tab=${b.dataset.tab}`)));
    try {
      const r = await api(`/api/sheet/${tab}`);
      const box = document.getElementById('lg');
      if (!box) return;
      const [head = [], ...rows] = r.rows;
      const a = document.getElementById('lg-open');
      if (r.url) { a.href = r.url; a.hidden = false; }
      document.getElementById('lg-n').textContent = `${rows.length} rows${r.problem ? ` · ${r.problem}` : ''}`;
      const shown = tab === 'ledger' ? rows.slice().reverse() : rows;
      const cell = (c) => (/^https?:\/\/\S+$/.test(c || '') ? link(c, 'open') : `<div class="clip">${esc(c ?? '')}</div>`);
      box.innerHTML = head.length ? `<table class="list"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${shown.map((x) => `<tr>${head.map((_, i) => `<td class="small">${cell(x[i])}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="empty">No rows yet.</td></tr>`}</tbody></table>` : '<div class="empty">This tab is empty.</div>';
    } catch (err) {
      const box = document.getElementById('lg');
      if (box) box.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    }
  }

  return { workspaces: viewWorkspaces, workspace: viewWorkspace, orders: viewOrders, photos: viewPhotos, projects: viewProjects, project: viewProject, package: viewPackage, websites: viewWebsites, mail: viewMail, ledger: viewLedger };
};
