/* Boss Command Center. Plain JS: hash routes, fetch to /api, live refresh every 5 s. */
(() => {
  const $view = document.getElementById('view');
  const $modal = document.getElementById('modal-root');
  const COLORS = { mara: '#7c3aed', andris: '#0e7490', elina: '#db2777', janis: '#ca8a04', liva: '#ea580c', arturs: '#2563eb', rita: '#059669', oskars: '#475569' };
  const STATUSES = ['Queued', 'In Progress', 'Blocked', 'Completed'];
  const PRIORITIES = ['Urgent', 'High', 'Medium', 'Low'];
  let EMPLOYEES = [];
  let refreshTimer = null;
  let charts = [];

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmt = (iso, withDate = true) => {
    if (!iso) return '-';
    const d = new Date(iso);
    const opts = { timeZone: 'Europe/Riga', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
    if (withDate) Object.assign(opts, { day: 'numeric', month: 'short' });
    return new Intl.DateTimeFormat('en-GB', opts).format(d);
  };
  const dur = (ms) => {
    if (ms == null) return '-';
    const m = Math.round(ms / 60000);
    return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
  };
  const badge = (s) => `<span class="badge s-${esc(String(s).replace(/\s+/g, '-'))}">${esc(s)}</span>`;
  const avatar = (id, name) => `<div class="avatar" style="background:${COLORS[id] || '#64748b'}">${esc(name[0])}</div>`;
  const empId = (name) => (EMPLOYEES.find((e) => e.name === name) || {}).id;
  const link = (href, text) => (href ? `<a href="${esc(href)}" target="${href.startsWith('/app') ? '_self' : '_blank'}">${esc(text || href)}</a>` : '-');

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
    });
    if (res.status === 401) {
      location.href = '/login';
      throw new Error('Signed out');
    }
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function toast(text) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

  function parseHash() {
    const [view, qs] = location.hash.slice(1).split('?');
    return { view: view || 'overview', params: new URLSearchParams(qs || '') };
  }

  function live(fn, ms = 5000) {
    clearInterval(refreshTimer);
    refreshTimer = setInterval(() => {
      if (!document.hidden && !$modal.innerHTML) fn().catch(() => {});
    }, ms);
  }

  function destroyCharts() {
    charts.forEach((c) => c.destroy());
    charts = [];
  }

  // ---------- sidebar status ----------
  async function loadSystem() {
    const s = await api('/api/system');
    const dot = (ok) => `<span class="dot" style="background:${ok ? '#34d399' : '#f87171'}"></span>`;
    document.getElementById('sys').innerHTML = `
      <div>${dot(s.ai.available)}AI ${s.ai.available ? 'on' : 'off'}</div>
      <div>${dot(s.ledger.configured)}Google Sheet ${s.ledger.configured ? 'linked' : 'not linked'}</div>
      <div>${dot(s.email.configured)}Daily email ${s.email.configured ? `at ${esc(s.briefTime)}` : 'not set up'}</div>
      <div style="margin-top:8px"><a href="#" id="logout" style="color:#86a59d">Sign out</a></div>`;
    document.getElementById('logout').onclick = async (e) => {
      e.preventDefault();
      await api('/api/logout', { method: 'POST' });
      location.href = '/login';
    };
    return s;
  }

  // The bar at the top of every page: demo mode (nothing is sent) or live, and whether this is the guest login.
  let sysInfo = null;
  async function drawModeBar() {
    sysInfo = await api('/api/system').catch(() => sysInfo);
    const bar = document.getElementById('mode-bar');
    if (!bar || !sysInfo) return;
    bar.hidden = false;
    bar.className = sysInfo.demoMode ? '' : 'live';
    bar.innerHTML = sysInfo.demoMode
      ? `<b>Demo mode:</b> the agency works fully, but nothing is sent to businesses or guests. ${sysInfo.held ? `${sysInfo.held} email(s) held so far.` : ''}${sysInfo.role === 'guest' ? ' You are signed in with the guest login.' : ' <a href="#settings">Settings</a>'}`
      : '<b>Live:</b> approved emails, client logins and booking emails go out for real.';
  }
  drawModeBar();
  setInterval(drawModeBar, 60000);

  async function loadCounts() {
    const [tasks, drafts] = await Promise.all([api('/api/tasks?limit=1'), api('/api/outputs?status=draft')]);
    const active = tasks.counts['In Progress'] + tasks.counts.Queued;
    const a = document.getElementById('n-active');
    a.hidden = !active;
    a.textContent = active;
    const b = document.getElementById('n-approvals');
    b.hidden = !drafts.length;
    b.textContent = drafts.length;
    const ready = (await api('/api/mail')).mail.filter((m) => m.box === 'received').length;
    const m = document.getElementById('n-mail');
    m.hidden = !ready;
    m.textContent = ready;
  }

  // ---------- Employees (overview) ----------
  async function viewOverview() {
    const render = async () => {
      const [emps, tasks, sys] = await Promise.all([api('/api/employees'), api('/api/tasks?limit=1'), api('/api/system')]);
      EMPLOYEES = emps;
      const c = tasks.counts;
      $view.innerHTML = `
        <div class="page-head"><div><h1>Your team</h1><p>Eight AI employees. Cards update every 5 seconds.</p></div>
          <a class="btn primary" href="#assign">Assign a task</a></div>
        ${!sys.ai.available ? `<div class="notice">The AI model is off: ${esc(sys.ai.problem)} Until then Elina, Janis, Liva, Arturs and Rita mark their tasks Blocked. Andris (lead search), Oskars (site audits) and Mara's daily brief work without it.</div>` : ''}
        <div class="grid g4" style="margin-bottom:14px">
          ${[['Queued', c.Queued], ['In progress', c['In Progress']], ['Blocked', c.Blocked], ['Completed', c.Completed]]
            .map(([l, v]) => `<div class="panel stat"><div class="v">${v}</div><div class="l">${l}</div></div>`)
            .join('')}
        </div>
        <div class="grid g4">
          ${emps
            .map(
              (e) => `<div class="panel emp">
              <div class="emp-top">${avatar(e.id, e.name)}<div><b>${esc(e.name)}</b><div class="role">${esc(e.title)}</div>${e.installedKit ? `<div class="small muted">Kit: ${esc(e.installedKit.slug)} ${esc(e.installedKit.version)}</div>` : ''}</div>
                <div style="margin-left:auto">${badge(e.status)}</div></div>
              <div class="now">${e.currentTask ? `<span class="muted">Working on</span> <a href="#" data-task="${esc(e.currentTask.task_id)}">${esc(e.currentTask.task_id)}</a>: ${esc(e.currentTask.title)}` : '<span class="muted">No task running</span>'}</div>
              <div class="emp-nums"><div><b>${e.todayCompleted}</b>done today</div><div><b>${e.todayOutputs}</b>outputs today</div><div><b>${e.queued}</b>queued</div><div><b style="color:${e.blocked ? 'var(--bad)' : ''}">${e.blocked}</b>blocked</div></div>
              <div style="display:flex;gap:6px"><button class="btn small" data-assign="${esc(e.name)}">Assign</button><button class="btn small" data-chat="${esc(e.id)}">Chat</button></div>
            </div>`,
            )
            .join('')}
        </div>`;
      $view.querySelectorAll('[data-task]').forEach((a) => (a.onclick = (ev) => { ev.preventDefault(); openTask(a.dataset.task); }));
      $view.querySelectorAll('[data-assign]').forEach((b) => (b.onclick = () => (location.hash = `#assign?agent=${b.dataset.assign}`)));
      $view.querySelectorAll('[data-chat]').forEach((b) => (b.onclick = () => (location.hash = `#chat?thread=${b.dataset.chat}`)));
    };
    await render();
    live(render);
  }

  // ---------- Task board ----------
  async function viewBoard(params) {
    const state = {
      agent: params.get('agent') || '',
      status: params.get('status') || '',
      priority: params.get('priority') || '',
      date: params.get('date') || '',
      q: params.get('q') || '',
      parent: params.get('parent') || '',
      mode: params.get('mode') || 'columns',
    };
    $view.innerHTML = `
      <div class="page-head"><div><h1>Task board</h1><p>Every task by every employee, live from the ledger database.</p></div>
        <div class="seg"><button data-mode="columns">Columns</button><button data-mode="table">Table</button></div></div>
      <div class="toolbar">
        <select id="f-agent"><option value="">All employees</option>${EMPLOYEES.map((e) => `<option>${esc(e.name)}</option>`).join('')}</select>
        <select id="f-status"><option value="">All statuses</option>${STATUSES.map((s) => `<option>${s}</option>`).join('')}</select>
        <select id="f-priority"><option value="">All priorities</option>${PRIORITIES.map((s) => `<option>${s}</option>`).join('')}</select>
        <input type="date" id="f-date" title="Created on">
        <input type="text" id="f-q" placeholder="Search title or ID" style="min-width:200px">
        ${state.parent ? `<span class="badge s-Queued">Sub-tasks of ${esc(state.parent)} <a href="#board">clear</a></span>` : ''}
      </div>
      <div id="board-body"></div>`;
    const ids = { agent: 'f-agent', status: 'f-status', priority: 'f-priority', date: 'f-date', q: 'f-q' };
    Object.entries(ids).forEach(([k, id]) => {
      const el = document.getElementById(id);
      el.value = state[k];
      el.oninput = () => { state[k] = el.value; render(); };
    });
    $view.querySelectorAll('[data-mode]').forEach((b) => {
      b.classList.toggle('on', b.dataset.mode === state.mode);
      b.onclick = () => { state.mode = b.dataset.mode; $view.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b)); render(); };
    });

    async function render() {
      const qs = new URLSearchParams(Object.entries(state).filter(([k, v]) => v && k !== 'mode'));
      const { tasks } = await api(`/api/tasks?${qs}`);
      const body = document.getElementById('board-body');
      if (!body) return;
      if (!tasks.length) {
        body.innerHTML = `<div class="panel empty">No tasks match. <a href="#assign">Assign one</a>.</div>`;
        return;
      }
      if (state.mode === 'table') {
        body.innerHTML = `<div class="panel" style="padding:0;overflow:auto"><table class="list"><thead><tr>
          <th>ID</th><th>Task</th><th>Employee</th><th>Priority</th><th>Status</th><th>Assigned by</th><th>Created</th><th>Deadline</th><th>Completed</th><th>Output</th></tr></thead><tbody>
          ${tasks.map((t) => `<tr class="click" data-id="${esc(t.task_id)}"><td class="mono">${esc(t.task_id)}</td><td>${esc(t.title)}${t.status === 'Blocked' ? `<div class="small" style="color:var(--bad)">${esc(t.blocked_reason)}</div>` : ''}</td>
            <td>${esc(t.agent)}</td><td class="p-${esc(t.priority)}">${esc(t.priority)}</td><td>${badge(t.status)}</td><td class="small">${esc(t.assigned_by)}</td>
            <td class="small">${fmt(t.created_at)}</td><td class="small">${esc(t.deadline || '-')}</td><td class="small">${fmt(t.completed_at)}</td><td class="small">${t.output_link ? 'yes' : '-'}</td></tr>`).join('')}
          </tbody></table></div>`;
      } else {
        body.innerHTML = `<div class="board">${STATUSES.map((s) => {
          const list = tasks.filter((t) => t.status === s);
          return `<div class="col"><div class="col-head"><span>${s}</span><span class="muted">${list.length}</span></div>
            ${list.map((t) => `<div class="card" data-id="${esc(t.task_id)}"><div class="meta"><span class="mono">${esc(t.task_id)}</span><span class="p-${esc(t.priority)}">${esc(t.priority)}</span></div>
              <div class="t">${esc(t.title)}</div>
              <div class="meta"><span>${esc(t.agent)}</span><span>${s === 'Completed' ? fmt(t.completed_at) : t.deadline ? 'due ' + esc(t.deadline) : fmt(t.created_at)}</span></div>
              ${s === 'Blocked' ? `<div class="why">${esc(t.blocked_reason)}</div>` : ''}</div>`).join('') || '<div class="muted small" style="padding:6px">Nothing here</div>'}
          </div>`;
        }).join('')}</div>`;
      }
      body.querySelectorAll('[data-id]').forEach((el) => (el.onclick = () => openTask(el.dataset.id)));
    }
    await render();
    live(render);
  }

  // ---------- task detail drawer ----------
  async function openTask(id) {
    const { task: t, events, outputs, children } = await api(`/api/tasks/${encodeURIComponent(id)}`);
    $modal.innerHTML = `<div class="modal-bg"><div class="modal">
      <button class="btn close" id="x">Close</button>
      <div class="mono muted">${esc(t.task_id)}</div><h2 style="margin:4px 0 8px">${esc(t.title)}</h2>
      ${badge(t.status)} <span class="p-${esc(t.priority)}" style="margin-left:8px">${esc(t.priority)}</span>
      ${t.status === 'Blocked' ? `<div class="notice" style="margin-top:12px"><b>Blocked:</b> ${esc(t.blocked_reason)}</div>` : ''}
      <div class="kv">
        <div>Employee</div><div>${esc(t.agent)}</div>
        <div>Assigned by</div><div>${esc(t.assigned_by)}</div>
        <div>Description</div><div style="white-space:pre-wrap">${esc(t.description || '-')}</div>
        <div>Deadline</div><div>${esc(t.deadline || '-')}</div>
        <div>Created</div><div>${fmt(t.created_at)}</div>
        <div>Started</div><div>${fmt(t.started_at)}</div>
        <div>Completed</div><div>${fmt(t.completed_at)}</div>
        <div>Output</div><div>${esc(t.output_summary || '-')}${t.output_link ? `<br>${link(t.output_link, 'Open output')}` : ''}</div>
        ${t.parent_task_id ? `<div>Came from</div><div><a href="#" data-open="${esc(t.parent_task_id)}">${esc(t.parent_task_id)}</a></div>` : ''}
        <div>Sheet ledger</div><div class="small">${t.sheet_error ? `<span style="color:var(--bad)">${esc(t.sheet_error)}</span>` : t.sheet_synced_at ? 'Synced ' + fmt(t.sheet_synced_at) : 'Not synced (sheet not linked)'}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${t.status === 'Blocked' || t.status === 'Completed' ? `<button class="btn primary" id="retry">${t.status === 'Blocked' ? 'Retry' : 'Run again'}</button>` : ''}
        ${t.status === 'Queued' ? `<button class="btn danger" id="block">Mark blocked</button>` : ''}
        ${t.status === 'Blocked' ? `<button class="btn" id="done">Mark completed</button>` : ''}
      </div>
      ${children.length ? `<h3 style="margin-top:18px">Follow-up tasks</h3><ul>${children.map((c) => `<li><a href="#" data-open="${esc(c.task_id)}">${esc(c.task_id)}</a> ${esc(c.title)} (${esc(c.agent)}) ${badge(c.status)}</li>`).join('')}</ul>` : ''}
      ${outputs.length ? `<h3 style="margin-top:18px">What was produced</h3>${outputs.map((o) => `<div style="margin:10px 0"><b>${esc(o.title)}</b> ${badge(o.status)} ${o.platform ? `<span class="muted small">${esc(o.platform)}</span>` : ''} ${o.path ? link(o.path, 'open') : ''}${o.body ? `<pre class="out">${esc(o.body)}</pre>` : ''}</div>`).join('')}` : ''}
      <h3 style="margin-top:18px">History</h3>
      <div class="timeline">${events.map((e) => `<div><b>${esc(e.to_status || '')}</b> <span class="muted small">${fmt(e.at)} by ${esc(e.actor)}</span>${e.note ? `<div class="small">${esc(e.note)}</div>` : ''}</div>`).join('')}</div>
    </div></div>`;
    const close = () => ($modal.innerHTML = '');
    document.getElementById('x').onclick = close;
    $modal.querySelector('.modal-bg').onclick = (e) => e.target.classList.contains('modal-bg') && close();
    $modal.querySelectorAll('[data-open]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openTask(a.dataset.open); }));
    const act = async (fn, msg) => { try { await fn(); toast(msg); openTask(id); } catch (err) { toast(err.message); } };
    const r = document.getElementById('retry');
    if (r) r.onclick = () => act(() => api(`/api/tasks/${id}/retry`, { method: 'POST' }), 'Queued again');
    const b = document.getElementById('block');
    if (b) b.onclick = () => { const reason = prompt('Why is it blocked?'); if (reason) act(() => api(`/api/tasks/${id}/status`, { method: 'POST', body: { status: 'Blocked', reason } }), 'Marked blocked'); };
    const d = document.getElementById('done');
    if (d) d.onclick = () => act(() => api(`/api/tasks/${id}/status`, { method: 'POST', body: { status: 'Completed', reason: 'Closed by the Boss' } }), 'Marked completed');
  }

  // ---------- Assign ----------
  async function viewAssign(params) {
    const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
    $view.innerHTML = `
      <div class="page-head"><div><h1>Assign a task</h1><p>Give it to Mara to plan and delegate, or straight to a specialist. It goes into the ledger at once.</p></div></div>
      <div class="grid g2">
      <form class="panel" id="f">
        <label for="agent">Employee</label>
        <select id="agent" required>${EMPLOYEES.map((e) => `<option value="${esc(e.name)}">${esc(e.name)}, ${esc(e.title)}</option>`).join('')}</select>
        <label for="title">Title</label>
        <input type="text" id="title" required style="width:100%" placeholder="Find 20 cafes in Liepāja with no website (or in Old Riga, or all over Latvia)">
        <label for="desc">Description</label>
        <textarea id="desc" placeholder="Details, links, a client's reply to process..."></textarea>
        <div class="grid g2"><div><label for="priority">Priority</label><select id="priority" style="width:100%">${PRIORITIES.map((p) => `<option ${p === 'Medium' ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
        <div><label for="deadline">Deadline</label><input type="date" id="deadline" style="width:100%" value="${tomorrow}"></div></div>
        <button class="btn primary" style="margin-top:16px" type="submit">Assign task</button>
      </form>
      <div class="panel"><h2>What each employee does with a task</h2>
        <ul class="small" style="line-height:1.7;padding-left:18px">
          <li><b>Mara</b> splits a request into tasks for the right people. Title "Daily brief" sends the email now.</li>
          <li><b>Andris</b> finds businesses in Latvia that need a website: name the type, the place (a Riga district, any town, or "all over Latvia") and the number. Each one then gets an email, a message and a demo website (add "list only" to skip that).</li>
          <li><b>Elina</b> drafts first-contact messages for new leads, or posts for LinkedIn, Instagram, Facebook.</li>
          <li><b>Janis</b> reads a client's reply pasted into the description, drafts our answer, writes the brief.</li>
          <li><b>Liva</b> makes a brand kit: colours, fonts, two logo concepts.</li>
          <li><b>Arturs</b> builds the demo landing page with a booking form.</li>
          <li><b>Rita</b> adds the chatbot to a client's demo page and tests it.</li>
          <li><b>Oskars</b> audits websites: put URLs in the description, or leave empty to audit approved client sites.</li>
        </ul></div>
      </div>`;
    if (params.get('agent')) document.getElementById('agent').value = params.get('agent');
    document.getElementById('f').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const t = await api('/api/tasks', {
          method: 'POST',
          body: {
            agent: document.getElementById('agent').value,
            title: document.getElementById('title').value,
            description: document.getElementById('desc').value,
            priority: document.getElementById('priority').value,
            deadline: document.getElementById('deadline').value || null,
          },
        });
        toast(`${t.task_id} assigned to ${t.agent}`);
        location.hash = '#board';
        setTimeout(() => openTask(t.task_id), 300);
      } catch (err) {
        toast(err.message);
      }
    };
  }

  // ---------- Reports ----------
  async function viewReports(params) {
    const period = params.get('period') === 'week' ? 'week' : 'day';
    const r = await api(`/api/reports?period=${period}`);
    destroyCharts();
    const t = r.totals;
    $view.innerHTML = `
      <div class="page-head"><div><h1>Reports</h1><p>${period === 'week' ? 'Last 7 days' : 'Today'}: ${esc(r.label)}. Computed live from the database.</p></div>
        <div style="display:flex;gap:8px"><div class="seg"><button data-p="day" class="${period === 'day' ? 'on' : ''}">Daily</button><button data-p="week" class="${period === 'week' ? 'on' : ''}">Weekly</button></div>
        <a class="btn" href="/api/reports/export.csv?period=${period}">Download CSV</a><button class="btn" id="pdf">Print / PDF</button></div></div>
      <div class="grid g4" style="margin-bottom:14px">
        ${[['Tasks completed', t.completed], ['Tasks created', t.created], ['Leads found', t.leads], ['Posts published', t.postsPublished], ['In progress now', t.inProgress], ['Blocked now', t.blocked], ['Demo sites built', t.sitesBuilt], ['Bookings taken', t.bookings]]
          .map(([l, v]) => `<div class="panel stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('')}
      </div>
      <div class="grid g2" style="margin-bottom:14px">
        <div class="panel"><h3>Tasks per day</h3><canvas id="c1" height="190"></canvas></div>
        <div class="panel"><h3>Leads found per day</h3><canvas id="c2" height="190"></canvas></div>
      </div>
      <div class="panel" style="margin-bottom:14px"><h3>Tasks completed by employee (${period === 'week' ? '7 days' : 'today'})</h3><canvas id="c3" height="120"></canvas></div>
      <div class="panel" style="padding:0;overflow:auto;margin-bottom:14px"><table class="list"><thead><tr><th>Employee</th><th>Completed</th><th>Pending</th><th>In progress</th><th>Blocked</th><th>Avg time to finish</th><th>KPIs</th></tr></thead><tbody>
        ${r.employees.map((e) => `<tr><td><b>${esc(e.name)}</b><div class="small muted">${esc(e.title)}</div></td><td>${e.completed}</td><td>${e.pending}</td><td>${e.inProgress}</td><td>${e.blocked}</td><td>${dur(e.avgCompletionMs)}</td><td class="small">${e.kpis.map((k) => `${esc(k.label)}: <b>${k.value}</b>`).join('<br>')}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="grid g2" style="margin-bottom:14px">
        <div class="panel" style="padding:0;overflow:auto"><h3 style="padding:14px 14px 4px">Company mail (${r.mail.length})</h3><table class="list"><thead><tr><th>Business</th><th>Subject or text</th><th>Status</th><th>When</th></tr></thead><tbody>
          ${r.mail.map((m) => `<tr><td><a href="#mail?box=${esc(m.box)}">${esc(m.business)}</a></td><td class="small">${esc((m.subject || m.body || '').slice(0, 90))}</td><td class="small">${esc(m.status)}</td><td class="small">${fmt(m.at)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No mail in this period</td></tr>'}
        </tbody></table></div>
        <div class="panel" style="padding:0;overflow:auto"><h3 style="padding:14px 14px 4px">Websites made (${r.websites.length})</h3><table class="list"><thead><tr><th>Name</th><th>State</th><th>Page</th></tr></thead><tbody>
          ${r.websites.map((w) => `<tr><td><a href="#websites">${esc(w.name)}</a></td><td class="small">${esc(w.state)}</td><td class="small">${link(w.path, 'open')}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No websites in this period</td></tr>'}
        </tbody></table></div>
      </div>
      <div class="grid g2">
        <div class="panel" style="padding:0;overflow:auto"><h3 style="padding:14px 14px 4px">Leads found (${r.leads.length})</h3><table class="list"><thead><tr><th>Business</th><th>Category</th><th>Contact</th><th>Source</th><th>Status</th></tr></thead><tbody>
          ${r.leads.map((l) => `<tr><td>${esc(l.name)}<div class="small muted">${esc(l.address || '')}</div></td><td>${esc(l.category)}</td><td class="small">${esc(l.email || l.phone || l.instagram || l.facebook || '-')}</td><td class="small">${esc(l.source)}</td><td>${esc(l.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No leads in this period</td></tr>'}
        </tbody></table></div>
        <div class="panel" style="padding:0;overflow:auto"><h3 style="padding:14px 14px 4px">Posts (${r.posts.length})</h3><table class="list"><thead><tr><th>Post</th><th>Platform</th><th>Status</th><th>Published</th></tr></thead><tbody>
          ${r.posts.map((p) => `<tr><td>${esc(p.title)}</td><td>${esc(p.platform)}</td><td>${badge(p.status)}</td><td class="small">${fmt(p.published_at)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No posts in this period</td></tr>'}
        </tbody></table></div>
      </div>`;
    $view.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => (location.hash = `#reports?period=${b.dataset.p}`)));
    document.getElementById('pdf').onclick = () => window.print();
    if (window.Chart) {
      const days = r.series.map((s) => s.day.slice(5));
      const base = { responsive: true, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } };
      charts.push(new Chart(document.getElementById('c1'), { type: 'bar', data: { labels: days, datasets: [
        { label: 'Created', data: r.series.map((s) => s.created), backgroundColor: '#a9dfe9' },
        { label: 'Completed', data: r.series.map((s) => s.completed), backgroundColor: '#0b6e99' }] }, options: base }));
      charts.push(new Chart(document.getElementById('c2'), { type: 'line', data: { labels: days, datasets: [
        { label: 'Leads', data: r.series.map((s) => s.leads), borderColor: '#0e7490', backgroundColor: '#0e749022', fill: true, tension: 0.25 }] }, options: { ...base, plugins: { legend: { display: false } } } }));
      charts.push(new Chart(document.getElementById('c3'), { type: 'bar', data: { labels: r.employees.map((e) => e.name), datasets: [
        { label: 'Completed', data: r.employees.map((e) => e.completed), backgroundColor: r.employees.map((e) => COLORS[e.id]) }] }, options: { ...base, indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } }));
    }
    live(async () => { if (parseHash().view === 'reports') await viewReports(params); }, 30000);
  }

  // ---------- Chat ----------
  const SUGGESTIONS = [
    'How many projects/tasks are currently running?',
    'What is the status of the sales team? How many leads were generated today? Give me the details.',
    'How many posts were published today, and on which platforms?',
    'Which tasks are blocked, and why?',
    'Which employee completed the most tasks this week?',
    'Assign a new task to the Content Writer: write 3 LinkedIn posts about our new service, due tomorrow.',
  ];
  async function viewChat(params) {
    const thread = params.get('thread') || 'mara';
    const who = EMPLOYEES.find((e) => e.id === thread) || EMPLOYEES[0];
    $view.innerHTML = `
      <div class="page-head"><div><h1>Chat</h1><p>Answers come from the live ledger and database. History is saved.</p></div></div>
      <div class="chat">
        <div class="panel threads">${EMPLOYEES.map((e) => `<button data-t="${esc(e.id)}" class="${e.id === thread ? 'on' : ''}">${avatar(e.id, e.name)}<span><b>${esc(e.name)}</b><br><span class="small muted">${esc(e.title)}</span></span></button>`).join('')}</div>
        <div class="panel chat-box">
          <div style="padding:12px 16px;border-bottom:1px solid var(--line);display:flex;gap:10px;align-items:center">${avatar(who.id, who.name)}<div><b>${esc(who.name)}</b><div class="small muted">${esc(who.title)}</div></div></div>
          <div class="msgs" id="msgs"></div>
          <div class="chips">${SUGGESTIONS.map((s) => `<button class="chip">${esc(s)}</button>`).join('')}</div>
          <form class="chat-input" id="cf"><textarea id="ci" placeholder="Message ${esc(who.name)}..."></textarea><button class="btn primary" type="submit" id="cs">Send</button></form>
        </div>
      </div>`;
    $view.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => (location.hash = `#chat?thread=${b.dataset.t}`)));
    const msgs = document.getElementById('msgs');
    const add = (role, content, at) => {
      const d = document.createElement('div');
      d.className = `msg ${role}`;
      d.textContent = content;
      const w = document.createElement('span');
      w.className = 'when';
      w.textContent = at ? fmt(at) : '';
      d.appendChild(w);
      msgs.appendChild(d);
      msgs.scrollTop = msgs.scrollHeight;
      return d;
    };
    const history = await api(`/api/chat/${thread}`);
    if (!history.length) add('assistant', `Hi, I'm ${who.name}. Ask me about the team's work, or tell me what to do.`);
    history.forEach((m) => add(m.role, m.content, m.created_at));
    const input = document.getElementById('ci');
    const send = async (text) => {
      if (!text.trim()) return;
      add('user', text, new Date().toISOString());
      input.value = '';
      const btn = document.getElementById('cs');
      btn.disabled = true;
      const wait = add('assistant', 'Checking the ledger...');
      try {
        const r = await api(`/api/chat/${thread}`, { method: 'POST', body: { message: text } });
        wait.remove();
        add('assistant', r.reply, new Date().toISOString());
        if (r.createdTasks?.length) toast(`Created ${r.createdTasks.join(', ')}`);
      } catch (err) {
        wait.textContent = `Error: ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    };
    document.getElementById('cf').onsubmit = (e) => { e.preventDefault(); send(input.value); };
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); } };
    $view.querySelectorAll('.chip').forEach((c) => (c.onclick = () => send(c.textContent)));
  }

  // ---------- Leads ----------
  const LEAD_STATUSES = ['New', 'Preparing', 'Draft ready', 'Approved to send', 'Contacted', 'Replied', 'Interested', 'Follow up later', 'Not interested', 'No need found', 'Do not contact', 'Dismissed', 'Won'];
  const CLOSED = ['Dismissed', 'No need found', 'Not interested', 'Do not contact'];
  const webUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : u ? 'https://' + u : '');
  const csvCell = (v) => { const s = String(v ?? ''); return '"' + (/^[=+\-@\t]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'; };
  async function viewLeads(params) {
    const task = params.get('task') || '';
    let leads = await api(`/api/leads${task ? `?task=${encodeURIComponent(task)}` : ''}`);
    const places = await api('/api/places').catch(() => ({ districts: [], towns: [] }));
    const state = { q: '', need: '', score: '', category: '', city: '', show: 'open' };
    const uniq = (k) => [...new Set(leads.map((l) => l[k]).filter(Boolean))].sort();
    const shown = () => leads
      .filter((l) => (state.show === 'all' ? true : state.show === 'closed' ? CLOSED.includes(l.status) : !CLOSED.includes(l.status)))
      .filter((l) => (!state.need || (l.need || 'Not checked yet') === state.need) && (!state.score || l.score === state.score) && (!state.category || l.category === state.category) && (!state.city || (l.city || 'Rīga') === state.city))
      .filter((l) => !state.q || [l.name, l.address, l.email, l.phone, l.category, l.evidence].join(' ').toLowerCase().includes(state.q.toLowerCase()))
      .sort((a, b) => ['High', 'Medium', 'Low'].indexOf(a.score || 'Low') - ['High', 'Medium', 'Low'].indexOf(b.score || 'Low') || b.id - a.id);
    const needs = [...new Set(leads.map((l) => l.need || 'Not checked yet'))].sort();
    const quick = async (title, description) => {
      const t = await api('/api/tasks', { method: 'POST', body: { agent: 'Andris', title, description, priority: 'High' } });
      toast(`${t.task_id}: Andris is on it. The list updates when he finishes.`);
      if (t.title.startsWith('Find ')) { toast(`${t.task_id}: Andris is searching. The project appears under Projects in a few seconds.`); location.hash = '#projects'; return; }
      const timer = setInterval(async () => {
        try {
          const { task: now } = await api(`/api/tasks/${t.task_id}`);
          if (!['Completed', 'Blocked'].includes(now.status)) return;
          clearInterval(timer);
          toast(now.output_summary || now.blocked_reason);
          if (parseHash().view === 'leads') viewLeads(params);
        } catch { clearInterval(timer); }
      }, 5000);
    };
    $view.innerHTML = `
      <div class="page-head"><div><h1>Leads</h1><p>Real businesses in Latvia that seem to need a website or web app${task ? `, found in ${esc(task)} <a href="#leads">show all</a>` : ''}. "No website found" means our checks found none, so click Search before you contact anyone.</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="l-check">Check leads again</button><button class="btn" id="l-csv">Download CSV</button></div></div>
      <form class="panel toolbar" id="l-find" style="margin-bottom:14px"><b>Find more:</b>
        <input type="number" id="lf-n" min="1" max="100" value="20" style="width:80px;border:1px solid #cfd6e0;border-radius:8px;padding:8px" aria-label="How many">
        <input type="text" id="lf-what" placeholder="any kind, or for example: hair salons" style="min-width:230px" aria-label="Kind of business">
        <select id="lf-where" aria-label="Where"><optgroup label="Riga"><option value="Riga">All Riga</option>${places.districts.map((d) => `<option value="${esc(d)}">${esc(d)}, Riga</option>`).join('')}</optgroup><optgroup label="Latvia"><option value="all of Latvia">All of Latvia, town by town</option>${places.towns.map((t) => `<option>${esc(t)}</option>`).join('')}</optgroup></select>
        <label style="margin:0;font-weight:400"><input type="checkbox" id="lf-list"> list only</label> <button class="btn primary" type="submit">Find businesses</button></form>
      <div class="grid g4" style="margin-bottom:14px" id="l-tiles"></div>
      <div class="toolbar">
        <input type="text" id="l-q" placeholder="Search" style="min-width:180px">
        <select id="l-need"><option value="">All needs</option>${needs.map((n) => `<option>${esc(n)}</option>`).join('')}</select>
        <select id="l-score"><option value="">All priorities</option><option>High</option><option>Medium</option></select>
        <select id="l-category"><option value="">All kinds</option>${uniq('category').map((n) => `<option>${esc(n)}</option>`).join('')}</select>
        <select id="l-city"><option value="">All towns</option>${[...new Set(leads.map((l) => l.city || 'Rīga'))].sort().map((n) => `<option ${state.city === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
        <select id="l-show"><option value="open">Open leads</option><option value="closed">Closed leads</option><option value="all">All leads</option></select>
        <span class="muted small" id="l-count"></span></div>
      <div class="panel" style="padding:0;overflow:auto"><table class="list"><thead><tr><th>Business</th><th>What they seem to need</th><th>Priority</th><th>Contact</th><th>Check yourself</th><th>Status</th></tr></thead><tbody id="l-body"></tbody></table></div>`;
    const draw = () => {
      const list = shown();
      const open = leads.filter((l) => !CLOSED.includes(l.status));
      document.getElementById('l-tiles').innerHTML = [['Open leads', open.length], ['High priority', open.filter((l) => l.score === 'High').length], ['With email', open.filter((l) => l.email).length], ['Not checked yet', open.filter((l) => !l.need).length]].map(([k, v]) => `<div class="panel stat"><div class="v">${v}</div><div class="l">${k}</div></div>`).join('');
      document.getElementById('l-count').textContent = `${list.length} shown`;
      document.getElementById('l-body').innerHTML = list.map((l) => {
        const site = webUrl(l.website);
        const social = [l.instagram && link(l.instagram.startsWith('http') ? l.instagram : `https://instagram.com/${l.instagram.replace('@', '')}`, 'Instagram'), l.facebook && link(l.facebook.startsWith('http') ? l.facebook : `https://facebook.com/${l.facebook}`, 'Facebook')].filter(Boolean).join(' ');
        return `<tr><td><b>${esc(l.name)}</b><div class="small muted">${esc(l.category || '')}${l.address ? ' · ' + esc(l.address) : ''}</div></td>
          <td><b>${esc(l.need || 'Not checked yet')}</b><div class="small muted">${esc(l.evidence || l.missing || '')}</div></td>
          <td class="p-${esc(l.score || 'Low')}">${esc(l.score || '-')}</td>
          <td class="small">${[l.email && esc(l.email), l.phone && esc(l.phone), social].filter(Boolean).join('<br>') || '-'}</td>
          <td class="small">${[site && link(site, 'Website'), link('https://www.google.com/search?q=' + encodeURIComponent(l.name + ' ' + (l.address || l.city || 'Riga')), 'Search'), l.lat && link(`https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lon}#map=18/${l.lat}/${l.lon}`, 'Map')].filter(Boolean).join(' · ')}</td>
          <td><button class="btn small" data-details="${l.id}" style="margin:0 4px 6px 0">Details</button><button class="btn small" data-prep="${l.id}" style="margin-bottom:6px">${['New', 'Preparing'].includes(l.status) ? 'Prepare email and demo' : 'Open report'}</button><select data-lead="${l.id}" aria-label="Status of ${esc(l.name)}">${[...new Set([...LEAD_STATUSES, l.status])].map((s) => `<option ${s === l.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></td></tr>`;
      }).join('') || '<tr><td colspan="6" class="empty">Nothing matches. Change the filters, or use "Find businesses" above.</td></tr>';
      document.querySelectorAll('[data-details]').forEach((b) => (b.onclick = () => window.openBusinessDetails(Number(b.dataset.details))));
      document.querySelectorAll('[data-prep]').forEach((b) => (b.onclick = async () => {
        const l = leads.find((x) => String(x.id) === b.dataset.prep);
        try { if (l.status === 'New') { const r = await api('/api/packages', { method: 'POST', body: { leads: [l.id] } }); location.hash = `#project?id=${r.project}`; return; } } catch (err) { toast(err.message); }
        location.hash = `#package?leads=${l.id}`;
      }));
      document.querySelectorAll('[data-lead]').forEach((s) => (s.onchange = async () => {
        try {
          const saved = await api(`/api/leads/${s.dataset.lead}`, { method: 'PATCH', body: { status: s.value } });
          leads = leads.map((l) => (l.id === saved.id ? saved : l));
          toast('Saved');
          draw();
        } catch (err) { toast(err.message); }
      }));
    };
    [['q', 'l-q'], ['need', 'l-need'], ['score', 'l-score'], ['category', 'l-category'], ['city', 'l-city'], ['show', 'l-show']].forEach(([k, id]) => (document.getElementById(id).oninput = (e) => { state[k] = e.target.value; draw(); }));
    document.getElementById('l-find').onsubmit = (e) => {
      e.preventDefault();
      const n = document.getElementById('lf-n').value || 20;
      const what = document.getElementById('lf-what').value.trim() || 'businesses of any kind';
      quick(`Find ${n} ${what} in ${document.getElementById('lf-where').value} that need a website or web app`, document.getElementById('lf-list').checked ? 'List only: no emails or demo websites.' : 'Check each one, then prepare an email, a message and a demo website for each.').catch((err) => toast(err.message));
    };
    document.getElementById('l-check').onclick = () => quick('Check leads again', 'Check up to 60 leads already in the list.').catch((err) => toast(err.message));
    document.getElementById('l-csv').onclick = () => {
      const cols = ['name', 'category', 'city', 'address', 'need', 'score', 'evidence', 'website', 'email', 'phone', 'instagram', 'facebook', 'status', 'source', 'created_at'];
      const csv = '\uFEFF' + [cols.join(','), ...shown().map((l) => cols.map((k) => csvCell(l[k])).join(','))].join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = 'opensign-ai-leads.csv';
      a.click();
      URL.revokeObjectURL(a.href);
    };
    draw();
  }

  // ---------- Bookings ----------
  async function viewBookings(params) {
    const site = params.get('site') || '';
    const render = async () => {
      const all = await api('/api/bookings');
      const sites = [...new Set(all.map((b) => b.client_slug))].sort();
      const rows = site ? all.filter((b) => b.client_slug === site) : all;
      $view.innerHTML = `
        <div class="page-head"><div><h1>Bookings</h1><p>${rows.length} booking(s) from client sites, soonest date first. The restaurant gets each request by email and confirms it; you can too. Updates every 15 seconds.</p></div>
          <select id="b-site"><option value="">All client sites</option>${sites.map((s) => `<option ${s === site ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
        <div class="panel" style="padding:0;overflow:auto"><table class="list"><thead><tr><th>When</th><th>People</th><th>Name</th><th>Contact</th><th>Status</th><th>Client site</th><th>Came from</th><th></th></tr></thead><tbody>
        ${rows.map((b) => `<tr><td><b>${esc(b.date || b.when_text || '-')}</b> ${esc(b.time || '')}<div class="small muted">received ${fmt(b.created_at)}</div></td><td>${esc(b.guests ?? b.party_size ?? '-')}</td><td><b>${esc(b.name || '-')}</b>${b.message ? `<div class="small muted">${esc(b.message)}</div>` : ''}</td><td class="small">${esc([b.phone, b.email].filter(Boolean).join(' · ') || b.contact || '-')}</td><td>${badge(b.status || 'waiting')}${b.ref ? `<div class="small muted">${esc(b.ref)}</div>` : ''}${b.notify_error ? `<div class="small" style="color:var(--bad)">${esc(b.notify_error)}</div>` : ''}</td><td>${link(`/sites/${b.client_slug}/`, b.client_slug)}</td><td>${b.source === 'chatbot' ? 'Chatbot' : 'Form'}</td>
          <td style="white-space:nowrap">${b.status === 'waiting' ? `<button class="btn small good" data-bk="${b.id}" data-a="confirm">Confirm</button> <button class="btn small" data-bk="${b.id}" data-a="decline">Decline</button>` : b.status === 'confirmed' ? `<button class="btn small" data-bk="${b.id}" data-a="cancel">Cancel</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No bookings yet. They appear here when a guest books on a client site.</td></tr>'}
        </tbody></table></div>`;
      $view.querySelectorAll('[data-bk]').forEach((b) => (b.onclick = async () => {
        const note = b.dataset.a === 'confirm' ? '' : prompt('A note for the guest (optional).');
        if (note === null) return;
        try { await api(`/api/bookings/${b.dataset.bk}/decide`, { method: 'POST', body: { action: b.dataset.a, note } }); toast('Done. The guest is emailed.'); render(); } catch (err) { toast(err.message); }
      }));
      document.getElementById('b-site').onchange = (e) => (location.hash = e.target.value ? `#bookings?site=${encodeURIComponent(e.target.value)}` : '#bookings');
    };
    await render();
    live(render, 15000);
  }

  // ---------- Approvals ----------
  const KIND = { message: 'Short message', demo_message: 'Demo email', finished_message: 'Website finished', outreach: 'Outreach message', post: 'Social post', reply: 'Reply to client', brand_kit: 'Brand kit', site: 'Demo site', chatbot: 'Chatbot', brief: 'Requirements brief', audit: 'Site audit' };
  async function viewApprovals(params) {
    const [drafts, approved, sys] = await Promise.all([api('/api/outputs?status=draft'), api('/api/outputs?status=approved'), api('/api/system')]);
    const mail = sys.mail || {};
    const demo = sys.demoMode;
    const sendLabel = (o) => (o.queued ? 'In the send queue' : demo ? (o.held ? 'Held again (demo mode)' : 'Hold (demo mode)') : mail.live ? `Send to ${esc(o.send_to)}` : 'Send test to me');
    const canMail = mail.configured && typeof mail.live === 'boolean';
    const waiting = approved.filter((o) => o.kind === 'outreach' || o.kind === 'post' || o.kind === 'reply' || o.kind === 'demo_message' || o.kind === 'finished_message' || o.kind === 'message');
    const item = (o, mode) => `<div class="approval" data-o="${o.id}">
      <div class="head"><div><span class="badge s-Queued">${esc(KIND[o.kind] || o.kind)}</span> <b>${esc(o.title)}</b>
        <div class="small muted">From ${esc(o.agent)}${o.platform ? ` · ${esc(o.platform)}` : ''} · ${o.task_id ? `<a href="#" data-task="${esc(o.task_id)}">${esc(o.task_id)}</a>` : ''} · ${fmt(o.created_at)}</div></div>
        ${o.path ? link(o.path, 'Open preview') : ''}</div>
      ${o.body ? `<pre class="out">${esc(o.body)}</pre>` : ''}
      <div class="actions">${mode === 'draft'
        ? `<button class="btn good" data-a="approve">Approve</button><button class="btn danger" data-a="reject">Send back</button>${o.body ? `<button class="btn" data-copy>Copy text</button>` : ''}`
        : `${o.held && demo ? '<span class="badge s-Completed" style="align-self:center">Held, ready to send when you go live</span>' : ''}${canMail && o.send_to ? `<button class="btn primary" data-send ${o.queued ? 'disabled' : ''}>${sendLabel(o)}</button>` : ''}<button class="btn" data-copy>Copy text</button><button class="btn${canMail && o.send_to ? '' : ' primary'}" data-a="${o.kind === 'post' ? 'mark_published' : 'mark_sent'}">${o.kind === 'post' ? 'I published it' : 'I sent it'}</button>`}</div>
    </div>`;
    $view.innerHTML = `
      <div class="page-head"><div><h1>Approvals</h1><p>Nothing reaches a business owner until you approve it. Approving a brand kit starts the site build; approving a demo site starts the chatbot.</p></div></div>
      <h2 style="margin:6px 0 10px">Waiting for you (${drafts.length})</h2>
      <div class="grid" style="margin-bottom:22px">${drafts.map((o) => item(o, 'draft')).join('') || '<div class="panel empty">Nothing waiting.</div>'}</div>
      <h2 style="margin:6px 0 10px">Approved, not sent yet (${waiting.length})</h2>
      ${mail.problem ? `<div class="notice">Email sending is off: ${esc(mail.problem)}</div>` : canMail && !mail.live ? '<div class="notice"><b>Test mode:</b> Send delivers to your own inbox, never to the client.</div>' : ''}
      <p class="muted small" style="margin-top:-4px">${canMail ? `Send works one message at a time: ${mail.sentToday} of ${mail.limit} client emails used today. ` : ''}Social posts and direct messages you send yourself, then mark them here so the reports count them.</p>
      <div class="grid">${waiting.map((o) => item(o, 'approved')).join('') || '<div class="panel empty">Nothing here.</div>'}</div>`;
    $view.querySelectorAll('[data-task]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openTask(a.dataset.task); }));
    $view.querySelectorAll('.approval').forEach((card) => {
      const id = card.dataset.o;
      const o = [...drafts, ...approved].find((x) => String(x.id) === id);
      card.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => {
        let comment;
        if (b.dataset.a === 'reject') { comment = prompt('What should change?'); if (!comment) return; }
        try {
          const r = await api(`/api/outputs/${id}/decide`, { method: 'POST', body: { action: b.dataset.a, comment } });
          toast(r.created ? `Done. Next task ${r.created.task_id} for ${r.created.agent}` : 'Done');
          viewApprovals(params);
          loadCounts();
        } catch (err) { toast(err.message); }
      }));
      const s = card.querySelector('[data-send]');
      if (s) s.onclick = async () => {
        // Demo mode: held, nothing goes out. Live: asked twice, the second time by typing SEND.
        let confirmWord;
        if (demo) {
          if (!confirm(`Hold this email for ${o.send_to}?\n\nDemo mode is on: nothing is sent. It stays approved and ready to send when you go live.`)) return;
        } else {
          if (!confirm(mail.live ? `Send this email to ${o.send_to}?` : 'Send a test copy to your own inbox?')) return;
          confirmWord = prompt(mail.live ? `Second check. This goes to ${o.send_to} now and can't be undone.\n\nType SEND to send it.` : 'Second check. Type SEND to send the test copy to your inbox.');
          if (confirmWord === null) return;
          if (confirmWord.trim().toUpperCase() !== 'SEND') { toast('Not sent: you did not type SEND.'); return; }
          confirmWord = 'SEND';
        }
        s.disabled = true;
        try {
          const r = await api(`/api/outputs/${id}/send`, { method: 'POST', body: confirmWord ? { confirm: confirmWord } : {} });
          toast(r.held ? `Held: demo mode is on, nothing went to ${r.to}` : r.test ? 'Test sent to your inbox' : `Sent to ${r.to}`);
          viewApprovals(params);
        } catch (err) { toast(err.message); s.disabled = false; }
      };
      const c = card.querySelector('[data-copy]');
      if (c) c.onclick = () => navigator.clipboard.writeText(o.body || '').then(() => toast('Copied'));
    });
  }

  // ---------- Audit log ----------
  // Who did what and when: sign-ins and failed ones, two-step codes, lockouts, every change. Kept 365 days.
  async function viewAudit() {
    const state = { q: '', actor: '', failed: false };
    $view.innerHTML = `
      <div class="page-head"><div><h1>Audit log</h1><p>Every sign-in (and failed one), two-step code, lockout and change made by you, the guest login or a client. No passwords, codes or message text are recorded. Kept for 365 days.</p></div><button class="btn" id="a-csv">Download CSV</button></div>
      <div class="toolbar"><input type="text" id="a-q" placeholder="Search actions" style="min-width:200px">
        <select id="a-who"><option value="">Everyone</option><option value="owner">Owner</option><option value="guest">Guest login</option><option value="unknown">Unknown (failed sign-ins)</option></select>
        <label style="margin:0;font-weight:400"><input type="checkbox" id="a-failed"> failed only</label></div>
      <div class="panel" style="overflow:auto"><table class="list"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Result</th><th>Address</th></tr></thead><tbody id="a-rows"><tr><td colspan="5" class="muted">Loading…</td></tr></tbody></table></div>`;
    let rows = [];
    const draw = async () => {
      rows = await api(`/api/audit?limit=500&q=${encodeURIComponent(state.q)}&actor=${encodeURIComponent(state.actor)}${state.failed ? '&failed=1' : ''}`);
      document.getElementById('a-rows').innerHTML = rows.map((r) => `<tr><td class="small">${fmt(r.at)}</td><td>${esc(r.actor)}</td><td>${esc(r.action)}</td><td>${r.ok ? '<span class="badge s-Completed">ok</span>' : '<span class="badge s-Blocked">failed</span>'}</td><td class="small muted">${esc(r.ip || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing recorded yet.</td></tr>';
    };
    document.getElementById('a-q').oninput = (e) => { state.q = e.target.value; draw(); };
    document.getElementById('a-who').onchange = (e) => { state.actor = e.target.value; draw(); };
    document.getElementById('a-failed').onchange = (e) => { state.failed = e.target.checked; draw(); };
    document.getElementById('a-csv').onclick = () => {
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = ['at,actor,role,action,ok,ip', ...rows.map((r) => [r.at, r.actor, r.role, r.action, r.ok, r.ip].map(q).join(','))].join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
      a.download = `opensign-audit-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
    };
    draw();
  }

  // ---------- Ready to launch ----------
  // Everything prepared for each business while in demo mode; once live, Send all approved (asked twice).
  const STATE = { none: ['Not written', 's-Blocked'], waiting: ['Waiting for approval', 's-Queued'], approved: ['Approved', 's-Completed'], held: ['Held, ready', 's-Completed'], queued: ['In the send queue', 's-Running'], sent: ['Sent', 's-Completed'] };
  const pill = (state) => { const [t, c] = STATE[state] || [state, 's-Queued']; return `<span class="badge ${c}">${esc(t)}</span>`; };
  async function viewLaunch() {
    const r = await api('/api/launch');
    const q = r.queue;
    const m = r.mail || {};
    $view.innerHTML = `
      <div class="page-head"><div><h1>Ready to launch</h1><p>Everything the agency has prepared for each business: demo website, chatbot, first email and follow-up. Green rows are ready to send when you go live.</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${r.demoMode ? '<span class="badge s-Queued" style="align-self:center">Demo mode: nothing is sent</span>' : `<button class="btn primary" id="send-all">Send all approved</button>`}${q.queued ? '<button class="btn danger" id="stop-all">Stop sending</button>' : ''}</div></div>
      <div class="grid g4" style="margin-bottom:14px">
        <div class="panel"><div class="small muted">Ready</div><div style="font-size:28px;font-weight:700">${r.totals.ready}</div></div>
        <div class="panel"><div class="small muted">Waiting for you</div><div style="font-size:28px;font-weight:700">${r.totals.waiting}</div></div>
        <div class="panel"><div class="small muted">Sent with Send all</div><div style="font-size:28px;font-weight:700">${q.sent}</div></div>
        <div class="panel"><div class="small muted">In the queue</div><div style="font-size:28px;font-weight:700">${q.queued}</div>${q.waitingForTomorrow ? '<div class="small muted">Daily limit reached: the rest goes tomorrow.</div>' : ''}</div>
      </div>
      ${m.configured && m.live === false ? '<div class="notice"><b>Gmail script in test mode:</b> emails to businesses would go to your own inbox. Set LIVE = true in the script before sending.</div>' : ''}
      ${q.notes.length ? `<div class="notice">Not sent: ${q.notes.map((n) => `${esc(n.title)} (${esc(n.note || n.status)})`).join('; ')}</div>` : ''}
      <div class="panel" style="overflow:auto"><table class="list"><thead><tr><th>Business</th><th>Town</th><th>Demo website</th><th>Chatbot</th><th>First email</th><th>Follow-up</th><th>Goes to</th><th>Status</th></tr></thead><tbody>
        ${r.rows.map((x) => `<tr>
          <td><b>${esc(x.lead.name)}</b></td><td>${esc(x.lead.city || 'Rīga')}</td>
          <td>${x.site ? `${pill(['approved', 'published'].includes(x.site.status) ? 'approved' : 'waiting')} ${x.site.path ? link(x.site.path, 'Open') : ''}` : pill('none')}</td>
          <td>${x.chatbot ? pill(x.chatbot === 'draft' ? 'waiting' : 'approved') : '<span class="muted small">none</span>'}</td>
          <td>${pill(x.first?.state || 'none')}</td>
          <td>${x.followup ? pill(x.followup.state) : '<span class="muted small">later</span>'}</td>
          <td class="small">${esc(x.to || '')}</td>
          <td>${x.ready ? '<span class="badge s-Completed">Ready</span>' : `<span class="small bad">${esc(x.missing.join('; '))}</span> <a href="#approvals" class="small">Fix</a>`}</td>
        </tr>`).join('') || '<tr><td colspan="8" class="muted">Nothing prepared yet. Assign Andris a search on the Leads page.</td></tr>'}
      </tbody></table></div>`;
    const all = document.getElementById('send-all');
    if (all) all.onclick = async () => {
      const list = await api('/api/launch/sendable');
      if (!list.length) { toast('There are no approved emails to send.'); return; }
      const lines = list.slice(0, 25).map((x) => `- ${x.title} → ${x.to}`).join('\n') + (list.length > 25 ? `\n…and ${list.length - 25} more` : '');
      if (!confirm(`Send ${list.length} approved email(s) to businesses?\n\n${lines}\n\nThey go out one by one within your daily limit; what does not fit today goes tomorrow.`)) return;
      const word = prompt(`Second check. ${list.length} email(s) will go to real businesses and can't be taken back.\n\nType SEND to start.`);
      if (word === null) return;
      if (word.trim().toUpperCase() !== 'SEND') { toast('Nothing sent: you did not type SEND.'); return; }
      try { await api('/api/launch/send-all', { method: 'POST', body: { confirm: 'SEND', count: list.length } }); toast(`Sending ${list.length} email(s)`); viewLaunch(); } catch (err) { toast(err.message); }
    };
    const stop = document.getElementById('stop-all');
    if (stop) stop.onclick = async () => {
      if (!confirm('Stop sending? Emails not sent yet stay approved.')) return;
      const s = await api('/api/launch/stop', { method: 'POST' });
      toast(`Stopped: ${s.stopped} email(s) not sent`); viewLaunch();
    };
  }

  // ---------- Settings ----------
  async function viewSettings() {
    const [s, sys] = await Promise.all([api('/api/settings'), api('/api/system')]);
    $view.innerHTML = `
      <div class="page-head"><div><h1>Settings</h1><p>How Elina and Janis write for you, and the state of the integrations.</p></div></div>
      <div class="grid g2">
        <form class="panel" id="f">
          <label for="bn">Sign messages as</label><input type="text" id="bn" style="width:100%" placeholder="Your name, OpenSign AI">
          <label for="lang">Language for outreach, posts and sites</label><select id="lang" style="width:100%">${['English', 'Latvian', 'Russian', 'Latvian and English', 'Latvian, Russian and English'].map((l) => `<option>${l}</option>`).join('')}</select>
          <label for="tone">Your tone: paste 2 or 3 messages you have written</label><textarea id="tone" style="min-height:180px"></textarea>
          <button class="btn primary" style="margin-top:14px" type="submit">Save</button>
        </form>
        <div class="panel"><h2>Integrations</h2>
          <div class="kv">
            <div>AI model</div><div>${sys.ai.available ? `On: ${esc(sys.ai.model)}` : `Off: ${esc(sys.ai.problem)}`}</div>
            <div>Google Sheet</div><div>${sys.ledger.configured ? `Linked${sys.ledger.sheetUrl ? ` · ${link(sys.ledger.sheetUrl, 'open sheet')}` : ''}${sys.ledger.pending ? ` · ${sys.ledger.pending} row(s) waiting` : ''}${sys.ledger.lastError ? `<div class="small" style="color:var(--bad)">${esc(sys.ledger.lastError)}</div>` : ''}` : 'Not linked: add service-account.json (see docs/google-setup.md)'}</div>
            <div>Client email</div><div>${sys.mail?.problem ? esc(sys.mail.problem) : typeof sys.mail?.live === 'boolean' ? `${sys.mail.live ? 'LIVE: messages go to clients' : 'Test mode: messages go to you'} · ${sys.mail.sentToday} of ${sys.mail.limit} sent today` : 'Not set up'}</div>
            <div>Daily email</div><div>${sys.email.configured ? `On, every day at ${esc(sys.briefTime)} (${esc(sys.timezone)})` : 'Off: set GMAIL_USER and GMAIL_APP_PASSWORD in .env'}<br><span class="small muted">Last sent: ${esc(sys.email.lastBriefDay || 'never')}</span></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/api/brief/preview" target="_blank">Preview today's brief</a><button class="btn primary" id="send">Send brief now</button></div>
        </div>
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="panel" id="demo-panel"><h2>Demo mode</h2><div class="muted small">Loading…</div></div>
        <div class="panel" id="guest-panel"><h2>Guest login</h2><div class="muted small">Loading…</div></div>
        <div class="panel" id="mfa-panel"><h2>Two-step login</h2><div class="muted small">Loading…</div></div>
        <div class="panel" id="dc-panel"><h2>Demo client</h2><div class="muted small">Loading…</div></div>
      </div>
      <div class="panel" style="margin-top:14px"><h2>Start fresh</h2>
        <p class="small muted">Clears old work: every task, project and old email, and every business you do not keep, with its drafts, photos, bookings and orders. Businesses with an animated website are kept, with everything of theirs. You see the full list before anything is deleted.</p>
        <button class="btn" id="fresh-open">Review what would be deleted</button>
        <div id="fresh"></div>
      </div>`;
    document.getElementById('bn').value = s.boss_name;
    document.getElementById('lang').value = s.outreach_language;
    document.getElementById('tone').value = s.boss_tone;
    document.getElementById('f').onsubmit = async (e) => {
      e.preventDefault();
      await api('/api/settings', { method: 'PUT', body: { boss_name: document.getElementById('bn').value, outreach_language: document.getElementById('lang').value, boss_tone: document.getElementById('tone').value } });
      toast('Saved');
    };
    document.getElementById('send').onclick = async () => {
      const r = await api('/api/brief/send', { method: 'POST' });
      toast(r.sent ? `Sent: ${r.subject}` : `Not sent: ${r.error}`);
    };    // Demo mode: only the owner can go live, typing their password again.
    const drawDemo = async () => {
      const sys = await api('/api/system');
      const held = sys.demoMode ? await api('/api/held-emails') : [];
      const owner = sys.role === 'boss';
      const el = document.getElementById('demo-panel');
      const m = sys.mail || {};
      const gmailLine = !m.configured ? '<p class="small muted">Gmail script: not set up.</p>'
        : m.problem ? `<p class="small bad">Gmail script: ${esc(m.problem)}</p>`
        : m.live ? `<p class="small">Gmail script: <b>live</b>, sends to businesses (${m.sentToday ?? 0} of ${m.limit ?? '?'} emails used today).</p>`
        : '<p class="small bad">Gmail script: <b>test mode</b> (LIVE = false). Emails to businesses would go to your own inbox. Set LIVE = true in the script before going live.</p>';
      el.innerHTML = `<h2>Demo mode</h2>
        ${sys.demoMode
          ? `<p><b>On.</b> Everything works, but nothing is sent to businesses or guests: approved emails, client logins and booking emails are held and listed below. Your daily brief still comes to you.</p>
             ${owner ? (sys.demoForced ? '<p class="small muted">Kept on by DEMO_MODE=on on the server.</p>' : '<button class="btn primary" id="go-live">Start the agency live</button>') : '<p class="small muted">Only the owner can switch the agency to live.</p>'}
             <h3 style="margin:14px 0 6px">Held emails (${held.length})</h3>
             <div style="max-height:240px;overflow:auto">${held.slice(0, 50).map((h) => `<div class="small" style="padding:5px 0;border-bottom:1px solid var(--line, #eef1f5)"><b>${esc(h.subject)}</b><div class="muted">to ${esc(h.to_addr)} · ${fmt(h.created_at)}</div></div>`).join('') || '<p class="muted small">None yet.</p>'}</div>`
          : `<p><b>Live.</b> Approved emails, client logins and booking emails go out for real.</p>${owner ? '<button class="btn" id="go-demo">Back to demo mode</button>' : ''}`}
        ${gmailLine}`;
      const live = document.getElementById('go-live');
      if (live) live.onclick = async () => {
        // Asked twice: a yes, then the password. If the Gmail script is still in test mode, asked twice more.
        if (!confirm('Start the agency live?\n\nFrom now on client logins and booking emails go out for real. Approved emails to businesses still wait for you: each is sent only after you confirm it twice, or with Send all approved on the Ready to launch page.')) return;
        const pw = prompt('Second check. Type your password to go live.');
        if (!pw) return;
        const go = async (extra = {}) => {
          const r = await fetch('/api/demo-mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: false, password: pw, ...extra }) });
          const body = await r.json().catch(() => ({}));
          if (r.status === 409 && body.warning === 'gmail_test_mode') {
            if (!confirm(`Warning: ${body.error}\n\nGo live anyway?`)) { toast('Still in demo mode.'); return; }
            const word = prompt('Second check. Emails to businesses would go to your own inbox until you change the script.\n\nType TEST MODE to go live anyway.');
            if (!word || word.trim().toUpperCase() !== 'TEST MODE') { toast('Still in demo mode.'); return; }
            return go({ acceptTestMode: 'TEST MODE' });
          }
          if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
          toast('The agency is live'); drawDemo(); drawModeBar();
        };
        try { await go(); } catch (err) { toast(err.message); }
      };
      const back = document.getElementById('go-demo');
      if (back) back.onclick = async () => { try { await api('/api/demo-mode', { method: 'POST', body: { on: true } }); toast('Back in demo mode'); drawDemo(); drawModeBar(); } catch (err) { toast(err.message); } };
      // The guest login (for a professor or a visitor): owner only.
      const g = document.getElementById('guest-panel');
      if (!owner) document.getElementById('dc-panel').innerHTML = '<h2>Demo client</h2><p class="small muted">Demo Kafejnīca is a made-up café for trying the client side. Open it from Workspaces ("Open as the client"), or sign in with the demo client login you were given.</p>';
      if (!owner) document.getElementById('mfa-panel').innerHTML = '<h2>Two-step login</h2><p class="small muted">The guest login always asks for a code from an authenticator app. Only the owner can change it.</p>';
      if (!owner) { g.innerHTML = '<h2>Guest login</h2><p class="small muted">You are signed in with the guest login. It works while demo mode is on, and cannot change logins, demo mode, or delete anything.</p>'; return; }
      const drawGuest = async (fresh = null) => {
        const info = (await api('/api/guest-login')).login;
        const addr = `${location.origin}/login`;
        g.innerHTML = `<h2>Guest login</h2><p class="small muted">For a professor or a visitor: they see and try the whole agency while demo mode is on, but cannot go live, change logins, reset or delete anything.</p>
          ${fresh?.mfa ? `<div class="notice"><b>Two-step login for the guest</b> (always on): they scan this QR code with an authenticator app, then type its code after the password. Shown only now.<br><img src="${fresh.mfa.qr}" alt="QR code for the guest login" width="160" height="160" style="display:block;margin:6px 0">Key: <code>${esc(fresh.mfa.secret.replace(/(.{4})/g, '$1 ').trim())}</code></div>` : ''}
          ${fresh ? `<div class="notice">The password is shown only now.<br>Address: <b>${esc(addr)}</b><br>Username: <b>${esc(fresh.username)}</b><br>Password: <b>${esc(fresh.password)}</b><br><button class="btn small" id="g-copy" style="margin-top:6px">Copy all three</button></div>` : ''}
          ${info ? `<p class="small">Username <b>${esc(info.username)}</b> · ${info.on ? 'on' : '<b>turned off</b>'} · ${info.last_login ? `last signed in ${fmt(info.last_login)}` : 'not signed in yet'}</p>` : ''}
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn${info ? '' : ' primary'}" id="g-make">${info ? 'New password' : 'Create guest login'}</button>${info ? `<button class="btn" id="g-toggle">${info.on ? 'Turn off' : 'Turn on'}</button>` : ''}</div>`;
        document.getElementById('g-make').onclick = async () => { if (info && !confirm('Make a new password? The old one stops working.')) return; drawGuest(await api('/api/guest-login', { method: 'POST' })); };
        const t = document.getElementById('g-toggle');
        if (t) t.onclick = async () => { await api('/api/guest-login', { method: 'PUT', body: { on: !info.on } }); drawGuest(); };
        const cp = document.getElementById('g-copy');
        if (cp) cp.onclick = async () => { await navigator.clipboard.writeText(`OpenSign AI (demo)\n${addr}\nUsername: ${fresh.username}\nPassword: ${fresh.password}${fresh.mfa ? `\nTwo-step key (authenticator app): ${fresh.mfa.secret}` : ''}`).catch(() => {}); toast('Copied'); };
      };
      // Two-step login for the owner.
      const drawMfa = async (setup = null) => {
        const el = document.getElementById('mfa-panel');
        const m = await api('/api/mfa');
        el.innerHTML = `<h2>Two-step login</h2>
          ${m.forcedOff ? '<p class="small bad">Turned off on the server (BOSS_MFA_OFF=1). Remove that setting once you have your phone again.</p>' : ''}
          ${m.owner
            ? `<p><b>On.</b> Every sign-in asks for a code from your authenticator app after the password.</p>
               <form id="mo"><label for="mo-pw">Password</label><input id="mo-pw" type="password" autocomplete="current-password" required style="width:100%"><label for="mo-code">Code from the app</label><input id="mo-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required style="width:100%"><button class="btn" style="margin-top:10px">Turn off</button></form>`
            : setup
              ? `<p class="small">1. Scan with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), or type the key.</p><img src="${setup.qr}" alt="QR code for your authenticator app" width="180" height="180" style="display:block;margin:6px 0"><p class="small muted">Key: <code>${esc(setup.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p>
                 <form id="mn"><label for="mn-code">2. Type the 6-digit code it shows</label><input id="mn-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required style="width:160px"> <button class="btn primary">Turn on</button></form>`
              : `<p class="small muted">Besides your password, a code from an app on your phone. If you lose the phone, set BOSS_MFA_OFF=1 on the server, sign in, and set it up again.</p>${owner ? '<button class="btn primary" id="mfa-start">Set up two-step login</button>' : ''}`}
          <p class="small muted" style="margin-top:8px">Guest login: ${m.guest ? 'two-step login on' : 'no two-step login yet (make a new password to add it)'}.</p>`;
        const st = document.getElementById('mfa-start');
        if (st) st.onclick = async () => { try { drawMfa(await api('/api/mfa/setup', { method: 'POST' })); } catch (err) { toast(err.message); } };
        const mn = document.getElementById('mn');
        if (mn) mn.onsubmit = async (e) => { e.preventDefault(); try { await api('/api/mfa/confirm', { method: 'POST', body: { code: document.getElementById('mn-code').value } }); toast('Two-step login is on'); drawMfa(); } catch (err) { toast(err.message); } };
        const mo = document.getElementById('mo');
        if (mo) mo.onsubmit = async (e) => { e.preventDefault(); try { await api('/api/mfa/disable', { method: 'POST', body: { password: document.getElementById('mo-pw').value, code: document.getElementById('mo-code').value } }); toast('Two-step login is off'); drawMfa(); } catch (err) { toast(err.message); } };
      };
      drawMfa();
      // The demo client: a made-up café for a lecturer or visitor to try the client side.
      const drawDemoClient = async (fresh = null) => {
        const el = document.getElementById('dc-panel');
        const { client } = await api('/api/demo-client');
        const addr = `${location.origin}/client`;
        el.innerHTML = `<h2>Demo client</h2><p class="small muted">A made-up café, Demo Kafejnīca, with its own website, bookings, plan and messages. A lecturer or visitor signs in to it as its client and never sees a real business. Its addresses are on the reserved .example domain, so nothing is ever emailed, and it stays out of Ready to launch.</p>
          ${fresh ? `<div class="notice">Shown only now.<br>Address: <b>${esc(addr)}</b><br>Email: <b>${esc(fresh.email)}</b><br>Password: <b>${esc(fresh.password)}</b><br>Two-step login (always on): scan with an authenticator app<img src="${fresh.mfa.qr}" alt="QR code for the demo client" width="160" height="160" style="display:block;margin:6px 0">Key: <code>${esc(fresh.mfa.secret.replace(/(.{4})/g, '$1 ').trim())}</code><br><button class="btn small" id="dc-copy" style="margin-top:6px">Copy</button></div>` : ''}
          ${client ? `<p class="small">Login <b>${esc(client.email)}</b> · ${client.lastLogin ? `last signed in ${fmt(client.lastLogin)}` : 'not signed in yet'} · ${link(client.site, 'Its website')} · <a href="#workspace?id=${client.workspaceId}">Its workspace</a></p>` : ''}
          <button class="btn${client ? '' : ' primary'}" id="dc-make">${client ? 'New password and key' : 'Create demo client'}</button>`;
        document.getElementById('dc-make').onclick = async () => {
          if (client && !confirm('Make a new password and two-step key? The old ones stop working.')) return;
          try { drawDemoClient(await api('/api/demo-client', { method: 'POST' })); } catch (err) { toast(err.message); }
        };
        const cp = document.getElementById('dc-copy');
        if (cp) cp.onclick = async () => { await navigator.clipboard.writeText(`OpenSign AI demo client\n${addr}\nEmail: ${fresh.email}\nPassword: ${fresh.password}\nTwo-step key (authenticator app): ${fresh.mfa.secret}`).catch(() => {}); toast('Copied'); };
      };
      drawDemoClient();
      drawGuest();
    };
    drawDemo();
    document.getElementById('fresh-open').onclick = async () => {
      const box = document.getElementById('fresh');
      const f = await api('/api/fresh');
      const kept = () => [...box.querySelectorAll('[data-keep]:checked')].map((c) => Number(c.dataset.keep));
      const sum = () => {
        const k = kept().length;
        box.querySelector('#fresh-sum').textContent = `Keeping ${k} of ${f.leads.length} businesses. Deleting ${f.leads.length - k} businesses, ${f.totals.tasks} tasks and ${f.totals.projects} projects.`;
      };
      box.innerHTML = `
        <div class="notice" style="margin-top:12px">Ticked businesses stay. The ones with an animated website are ticked for you; tick or untick any.${f.totals.working ? ` ${f.totals.working} task(s) being worked on right now are left to finish.` : ''}</div>
        <div style="display:flex;gap:8px;margin:10px 0"><button class="btn small" id="fresh-all">Tick all</button><button class="btn small" id="fresh-none">Untick all</button><button class="btn small" id="fresh-sites">Only animated websites</button></div>
        <div style="max-height:420px;overflow:auto;border:1px solid var(--line, #e3e7ee);border-radius:8px">
          <table class="table" style="width:100%"><thead><tr><th>Keep</th><th>Business</th><th>Animated website</th><th>Workspace</th><th>Status</th></tr></thead><tbody>
          ${f.leads.map((l) => `<tr><td><input type="checkbox" data-keep="${l.id}" ${l.keep ? 'checked' : ''} aria-label="Keep ${esc(l.name)}"></td><td><b>${esc(l.name)}</b><div class="small muted">${esc(l.category || '')}${l.email ? ` · ${esc(l.email)}` : ''}</div></td><td>${l.site ? badge(l.site) : '-'}</td><td>${l.workspace ? badge(l.workspace) : '-'}</td><td>${esc(l.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No businesses.</td></tr>'}
          </tbody></table></div>
        <p id="fresh-sum" style="font-weight:600"></p>
        <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="fresh-chat"> Also clear the chat history (${f.totals.chat} messages)</label>
        <label for="fresh-confirm" style="margin-top:10px">This cannot be undone. Type DELETE to confirm</label>
        <input id="fresh-confirm" type="text" autocomplete="off" style="max-width:220px">
        <button class="btn" id="fresh-go" style="margin-left:8px;background:var(--bad, #b42318);color:#fff;border-color:transparent" disabled>Delete the rest</button>`;
      box.querySelectorAll('[data-keep]').forEach((c) => (c.onchange = sum));
      const tick = (fn) => { box.querySelectorAll('[data-keep]').forEach((c) => (c.checked = fn(f.leads.find((l) => l.id === Number(c.dataset.keep))))); sum(); };
      box.querySelector('#fresh-all').onclick = () => tick(() => true);
      box.querySelector('#fresh-none').onclick = () => tick(() => false);
      box.querySelector('#fresh-sites').onclick = () => tick((l) => l.keep);
      const go = box.querySelector('#fresh-go');
      box.querySelector('#fresh-confirm').oninput = (e) => { go.disabled = e.target.value.trim() !== 'DELETE'; };
      go.onclick = async () => {
        if (!confirm(`Delete everything except the ${kept().length} ticked businesses? This cannot be undone.`)) return;
        go.disabled = true; go.textContent = 'Deleting…';
        try {
          const r = await api('/api/fresh', { method: 'POST', body: { keep: kept(), clearChat: box.querySelector('#fresh-chat').checked, confirm: 'DELETE' } });
          const parts = Object.entries(r.deleted).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`);
          box.innerHTML = `<div class="notice" style="margin-top:12px"><b>Done.</b> Kept ${r.kept} businesses. Deleted ${esc(parts.join(', ') || 'nothing')}.${typeof r.sheet === 'string' ? `<br>${esc(r.sheet)}` : r.sheet ? '<br>The Google Sheet task list was rewritten too.' : ''}</div>`;
          loadCounts?.();
        } catch (err) { toast(err.message); go.disabled = false; go.textContent = 'Delete the rest'; }
      };
      sum();
    };
  }

  // ---------- router ----------
  const VIEWS = { ...window.agencyPages({ $view, $modal, api, esc, fmt, badge, link, toast, live, parseHash, openTask, loadCounts }), overview: viewOverview, board: viewBoard, assign: viewAssign, reports: viewReports, chat: viewChat, leads: viewLeads, bookings: viewBookings, approvals: viewApprovals, launch: viewLaunch, audit: viewAudit, settings: viewSettings };
  async function route() {
    clearInterval(refreshTimer);
    destroyCharts();
    $modal.innerHTML = '';
    const { view, params } = parseHash();
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === ({ package: 'projects', project: 'projects', workspace: 'workspaces' }[view] || view)));
    // On a phone the menu is one sideways row: keep the current page's item in sight.
    const on = document.querySelector('#nav a.on');
    if (on && window.matchMedia('(max-width: 800px)').matches) { const nav = on.parentElement; nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2; }
    try {
      await (VIEWS[view] || viewOverview)(params);
    } catch (err) {
      $view.innerHTML = `<div class="panel empty">Could not load this page: ${esc(err.message)}</div>`;
    }
  }

  (async () => {
    EMPLOYEES = await api('/api/employees');
    await loadSystem();
    loadCounts();
    setInterval(() => !document.hidden && loadCounts().catch(() => {}), 10000);
    window.addEventListener('hashchange', route);
    route();
  })();
})();
