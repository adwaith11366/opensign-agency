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
  function editWebsite(w, after) {
    const p = w.page;
    if (!p) return toast('This page was made before editing existed. Ask Arturs to build it again.');
    const t = p.theme || {};
    const item = (i = {}) => `<div class="site-item"><input type="text" data-k="name" placeholder="Name" value="${esc(i.name || '')}"><input type="text" data-k="price" placeholder="Price" value="${esc(i.price || '')}"><button type="button" class="btn small danger" data-del>Remove</button><input type="text" data-k="description" class="wide" placeholder="Description" value="${esc(i.description || '')}"></div>`;
    const input = (id, label, v) => `<label for="${id}">${label}</label><input type="text" id="${id}" style="width:100%" value="${esc(v || '')}">`;
    modal(`<h2 style="margin:0 0 4px">Edit website: ${esc(w.name)}</h2><p class="muted small">${w.status === 'draft' ? 'Not public yet.' : w.online ? 'Saving changes the public page straight away.' : 'Offline.'}${p.source ? ` Facts from ${esc(p.source)}.` : ''}</p>
      ${input('w-name', 'Name', p.business_name)}${input('w-tag', 'Line under the name', p.tagline)}
      <label for="w-about">About</label><textarea id="w-about" style="min-height:90px"></textarea>
      <label>Products or services</label><div id="w-items">${p.items.map(item).join('')}</div><button type="button" class="btn small" id="w-add">Add one</button>
      <label for="w-hours">Opening hours, one line each</label><textarea id="w-hours" style="min-height:110px"></textarea>${p.hours_spec ? '<p class="muted small">Changing the hours here turns off the ready-made booking times; visitors then type a time.</p>' : ''}
      <div class="grid g2"><div>${input('w-address', 'Address', p.address)}</div><div>${input('w-phone', 'Phone', p.phone)}</div><div>${input('w-email', 'Email', p.email)}</div>
      <div><label for="w-main">Colours: buttons, header</label><input type="color" id="w-main" value="${esc(t.main || '#2f4858')}"> <input type="color" id="w-dark" aria-label="Header colour" value="${esc(t.dark || '#1b2a33')}"></div></div>
      <label style="margin-top:12px"><input type="checkbox" id="w-demo" ${p.demo ? 'checked' : ''}> Demo: show the "not the official website" notice, and send no bookings</label>
      <button class="btn primary" id="w-save" style="margin-top:12px">Save website</button>`);
    document.getElementById('w-about').value = p.about || '';
    document.getElementById('w-hours').value = (p.hours || []).join('\n');
    const list = document.getElementById('w-items');
    list.onclick = (e) => e.target.matches('[data-del]') && e.target.parentElement.remove();
    document.getElementById('w-add').onclick = () => list.insertAdjacentHTML('beforeend', item());
    const val = (id) => document.getElementById(id).value;
    document.getElementById('w-save').onclick = () => {
      const demo = document.getElementById('w-demo').checked;
      if (p.demo && !demo && !confirm('Turn off the demo notice? Do this only when the owner has agreed to the website.')) return;
      const theme = { ...(p.theme || val('w-main') !== '#2f4858' ? { main: val('w-main') } : {}), ...(p.theme || val('w-dark') !== '#1b2a33' ? { dark: val('w-dark') } : {}) };
      run(() => api(`/api/websites/${w.id}`, { method: 'PUT', body: {
        business_name: val('w-name'), tagline: val('w-tag'), about: val('w-about'), hours: val('w-hours').split('\n'), address: val('w-address'), phone: val('w-phone'), email: val('w-email'), demo, theme,
        items: [...list.children].map((d) => Object.fromEntries([...d.querySelectorAll('[data-k]')].map((i) => [i.dataset.k, i.value]))),
      } }), 'Website saved', async () => { closeModal(); await after(); });
    };
    return undefined;
  }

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
        ${shops.map((s) => { const l = s.lead; return `<tr><td><b>${esc(l.name)}</b><div class="small muted">${esc([l.category, l.address].filter(Boolean).join(' · '))}</div>${l.hours ? `<div class="small muted">${esc(l.hours)}</div>` : ''}</td>
          <td class="small">${[l.email && esc(l.email), l.phone && esc(l.phone), l.instagram && 'Instagram', l.facebook && 'Facebook'].filter(Boolean).join('<br>') || '-'}</td>
          <td class="small">${esc(l.need || '-')}</td><td class="small">${esc(s.look)}</td><td>${step(s.email)}</td><td>${step(s.message)}</td>
          <td>${s.site_path ? link(s.site_path, s.website) : step(s.website)}</td><td>${step(s.chatbot)}</td><td title="${esc(s.checked_note)}">${step(s.checked)}</td><td>${step(s.followup)}</td><td class="small">${esc(s.sent)}</td><td>${s.replies ? `<a href="#mail?box=received">${s.replies}</a>` : 0}</td></tr>`; }).join('') || '<tr><td colspan="12" class="empty">Andris has not passed any shops on yet.</td></tr>'}
        </tbody></table></div>`;
      wireTasks();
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

  // ---------- Websites ----------
  async function viewWebsites() {
    const state = { q: '', show: '' };
    let all = [];
    const draw = () => {
      const list = all.filter((w) => (!state.show || w.state === state.show) && (!state.q || `${w.name} ${w.slug}`.toLowerCase().includes(state.q.toLowerCase())));
      document.getElementById('ws-tiles').innerHTML = tiles([['Websites made', all.length], ['Online', all.filter((w) => w.online).length], ['Waiting for approval', all.filter((w) => w.status === 'draft').length], ['Bookings', all.reduce((s, w) => s + w.bookings, 0)]]);
      document.getElementById('ws-body').innerHTML = list.map((w) => `<tr data-w="${w.id}"><td><b>${esc(w.name)}</b><div class="small muted">${esc(w.kind)} · ${esc(w.slug)}</div></td>
        <td>${badge(w.state)}</td><td class="small">${link(w.path, w.status === 'draft' ? 'Open preview' : 'Open website')}${w.online ? `<br><button class="btn small" data-a="copy">Copy address</button>` : ''}</td>
        <td class="small">${esc(w.email || '-')}<div class="muted">${esc(w.lead_status || '')}</div></td><td>${w.bookings ? `<a href="#bookings?site=${esc(w.slug)}">${w.bookings}</a>` : 0}</td>
        <td class="small">${fmt(w.created_at)}${w.edited_at ? `<div class="muted">edited ${fmt(w.edited_at)}</div>` : ''}</td>
        <td><div class="actions"><button class="btn small primary" data-a="edit">Edit</button>${w.status === 'draft' ? '<button class="btn small good" data-a="approve">Approve</button>' : w.status === 'offline' ? '<button class="btn small" data-a="online">Put online</button>' : w.online ? '<button class="btn small danger" data-a="offline">Take offline</button>' : ''}</div></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No websites match.</td></tr>';
      document.querySelectorAll('#ws-body tr[data-w]').forEach((tr) => {
        const w = all.find((x) => String(x.id) === tr.dataset.w);
        const on = (a, fn) => { const b = tr.querySelector(`[data-a="${a}"]`); if (b) b.onclick = fn; };
        on('edit', () => editWebsite(w, load));
        on('copy', () => navigator.clipboard.writeText(w.url).then(() => toast('Copied')));
        on('approve', () => run(() => post(`/api/outputs/${w.id}/decide`, { action: 'approve' }), (r) => (r.created ? `Approved. Next: ${r.created.task_id} for ${r.created.agent}` : 'Approved and online'), load));
        on('offline', () => confirm(`Take ${w.name} offline? Visitors will no longer see it.`) && run(() => post(`/api/websites/${w.id}/offline`), 'Offline', load));
        on('online', () => run(() => post(`/api/websites/${w.id}/online`), 'Online', load));
      });
    };
    const load = async () => { all = await api('/api/websites'); if (parseHash().view === 'websites') draw(); };
    $view.innerHTML = `
      <div class="page-head"><div><h1>Websites</h1><p>Every website the agency has made. Edit the name, texts, items, hours, contacts and colours here.</p></div><a class="btn" href="#ledger?tab=websites">Google Sheet</a></div>
      <div id="ws-tiles"></div>
      <div class="toolbar"><input type="text" id="ws-q" placeholder="Search by name" style="min-width:200px"><select id="ws-show"><option value="">All</option><option>Waiting for approval</option><option>New version waiting</option><option>Online</option><option>Offline</option></select></div>
      <div class="panel" style="padding:0;overflow:auto"><table class="list"><thead><tr><th>Name</th><th>State</th><th>Page</th><th>Client</th><th>Bookings</th><th>Made</th><th></th></tr></thead><tbody id="ws-body"></tbody></table></div>`;
    document.getElementById('ws-q').oninput = (e) => { state.q = e.target.value; draw(); };
    document.getElementById('ws-show').oninput = (e) => { state.show = e.target.value; draw(); };
    await load();
    live(load, 15000);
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

  return { projects: viewProjects, project: viewProject, package: viewPackage, websites: viewWebsites, mail: viewMail, ledger: viewLedger };
};
