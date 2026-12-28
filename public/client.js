const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (t) => (t ? new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const view = document.getElementById('view');
const DAYS = { Mo: 'Monday', Tu: 'Tuesday', We: 'Wednesday', Th: 'Thursday', Fr: 'Friday', Sa: 'Saturday', Su: 'Sunday' };
async function call(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (res.status === 401) { location.href = '/client'; throw new Error('Please sign in.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
let profileOpen = false, plansData = null, bookingsData = null, size = 'desktop', poll = null, tab = 'bookings', content = null, menuEdit = null;
function draw(p) {
  const y = window.scrollY;
  const step = p.stages.indexOf(p.status);
  const working = p.studio?.state === 'working';
  const asking = p.studio?.state === 'asking';
  const need = asking ? (p.studio.missing || []) : [];
  view.className = '';
  view.innerHTML = `
    ${p.agencyView ? '<div class="notice" style="margin:0 0 10px;background:#eef3f8;border-color:#cfe0ee;color:#1c2430"><b>You are seeing this page as the client sees it,</b> opened from the agency\'s workspace.</div>' : ''}
    ${p.demoMode ? '<div class="notice" style="margin:0 0 10px"><b>Demo mode:</b> everything works, but no emails are sent to anyone.</div>' : ''}
    <div class="panel"><h2>${esc(p.business)}</h2>
      <div class="muted">We are making: ${esc(p.making.join(', ') || 'your website')}</div>
      <div class="steps">${p.stages.map((s, i) => `<span class="${i < step ? 'done' : i === step ? 'on' : ''}">${i + 1}. ${esc(s)}</span>`).join('')}</div>
      <p style="margin:8px 0 0">${esc(p.now)}</p>
    </div>
    ${profileHtml(p)}
    <div class="studio">
      <div class="panel stage">
        <div class="stage-bar"><h3>Your website</h3>
          ${p.drafts.find((d) => d.key === 'website') ? `<div style="display:flex;gap:8px;align-items:center"><div class="seg" role="group" aria-label="Screen size"><button type="button" data-size="desktop" class="${size === 'desktop' ? 'on' : ''}">Computer</button><button type="button" data-size="phone" class="${size === 'phone' ? 'on' : ''}">Phone</button></div><a class="btn small" href="/client/preview/website" target="_blank" rel="noopener">Full screen</a></div>` : ''}</div>
        ${p.drafts.find((d) => d.key === 'website')
          ? `<div class="frame-wrap ${size}${working ? ' busy' : ''}" id="frame-wrap"><iframe id="site" title="Your website" src="/client/preview/website?v=${esc(p.studio?.version || 0)}"></iframe><div class="working-veil"><div><span class="spin"></span> Arturs is updating your website…</div></div></div>`
          : `<div class="no-site">${p.live.length ? 'Your website is online: open it from "Your pages" below.' : 'Your website is not built yet. Tell Arturs what you would like and it appears here.'}</div>`}
      </div>
      <div class="panel agent">
        <div class="agent-head"><div class="avatar${working ? ' live' : ''}">A</div><div><b>Arturs</b><div class="small muted">${working ? 'Working on your website now…' : 'Your web developer · changes your site while you watch'}</div></div></div>
        <div class="chat" id="chat">${p.messages.map((m) => `<div class="bubble ${m.who === 'You' ? 'me' : 'them'}"><small>${esc(m.who)} · ${esc(when(m.at))}</small>${esc(m.text.replace(/^Live change: /, ''))}</div>`).join('')}
          ${working ? `<div class="bubble them"><small>Arturs · now</small><ul class="steps-live">${(p.studio.steps || []).map((st) => `<li>${st.done ? '<span class="tick">✓</span>' : '<span class="spin dark"></span>'}${esc(st.text)}</li>`).join('')}</ul></div>` : ''}</div>
        ${need.length ? `<div class="ask-up" id="ask-up"><b class="small">Upload a photo for Arturs</b>
          <div class="ask-up-row"><select id="au-role" aria-label="What the photo is">${Object.entries({ menu: 'A dish, drink or product', logo: 'Our logo', interior: 'Inside', exterior: 'Outside', hero: 'Opening photo', photo: 'Other' }).map(([k, v]) => `<option value="${k}" ${(/logo/i.test(need[0]) ? k === 'logo' : k === 'menu') ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <input type="text" id="au-name" maxlength="120" value="${esc(need[0])}" aria-label="What is in the photo"></div>
          <input type="file" id="au-file" accept="image/jpeg,image/png,image/webp" aria-label="Photo file">
          <div class="ask-row"><button type="button" class="btn primary" id="au-go">Upload and continue</button><button type="button" class="btn" id="au-similar">Use a similar photo</button></div></div>` : ''}
        ${p.canChangeLive && !asking ? `<div class="chips">${['Make the colours warmer', 'Use new photos', 'Try different animations', 'Give it a fresh new look', 'Make the opening line shorter', 'Hide the booking section'].map((c) => `<button type="button" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
        <form id="ask">
          <label for="txt" class="small" style="margin-top:0">${asking ? 'Your answer to Arturs' : p.canChangeLive ? 'What should Arturs change?' : 'Your message to the team'}</label>
          <textarea id="txt" rows="3" maxlength="1500" placeholder="${p.canChangeLive ? 'For example: use a dark green background and say we have vegan cakes' : 'Suggestions, questions or changes you would like'}" ${working ? 'disabled' : ''}></textarea>
          <div class="ask-row">${p.canChangeLive ? `<button class="btn primary" id="go-live" ${working ? 'disabled' : ''}>${asking ? 'Answer Arturs' : 'Change it now'}</button>` : ''}<button class="btn" type="button" id="to-team" ${working ? 'disabled' : ''}>Send to the team</button><span class="small muted" id="said"></span></div>
        </form>
        <a href="#" class="small" id="to-dash" style="margin-top:10px">Add your photos, logo, menu or details yourself in My business ↓</a>
      </div>
    </div>
    <div class="panel dash" style="margin-top:14px">
      <div class="dash-head"><div><h2 style="font-size:20px">My business</h2><div class="small muted">Change your name, words, menu, photos and contact details. Your website shows each change as soon as you save.</div></div></div>
      <div class="tabs" role="tablist">${[['bookings', 'Bookings'], ['plans', 'Plans and payment'], ['words', 'Name and words'], ['menu', 'Menu'], ['photos', 'Photos'], ['contact', 'Contact details']].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" class="${tab === k ? 'on' : ''}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>
      <div class="tab-body" data-body="bookings" ${tab === 'bookings' ? '' : 'hidden'}><div id="t-bookings" class="muted">Loading…</div></div>
      <div class="tab-body" data-body="plans" ${tab === 'plans' ? '' : 'hidden'}><div id="t-plans" class="muted">Loading…</div></div>
      <div class="tab-body" data-body="words" ${tab === 'words' ? '' : 'hidden'}><div id="t-words" class="muted">Loading…</div></div>
      <div class="tab-body" data-body="menu" ${tab === 'menu' ? '' : 'hidden'}><div id="t-menu" class="muted">Loading…</div></div>
      <div class="tab-body" data-body="photos" ${tab === 'photos' ? '' : 'hidden'}><div id="t-photos" class="muted">Loading…</div></div>
      <div class="tab-body" data-body="contact" ${tab === 'contact' ? '' : 'hidden'}>
        <div><h3 style="margin-top:0">Contact details</h3>
          <p class="small muted" style="margin-top:0">What your site shows. Add what is missing, change what is wrong, or remove what you do not want shown, then save: your pages show it straight away.</p>
          <form id="det">
            <div class="grid g2" style="gap:0 12px">
              ${[['phone', 'Phone', 'tel', '+371 2000 0000'], ['email', 'Email on the site', 'email', 'hello@yourcafe.lv'], ['address', 'Address', 'text', 'Street 1, Riga'], ['website', 'Website', 'url', 'https://'], ['instagram', 'Instagram', 'text', '@yourcafe'], ['facebook', 'Facebook', 'text', 'page name or link'], ['tiktok', 'TikTok', 'text', '@yourcafe'], ['whatsapp', 'WhatsApp', 'tel', '+371 2000 0000']].map(([k, label, type, ph]) => { const off = p.contact.removed.includes(k); return `<div><label for="d-${k}">${label}</label><div class="field-x"><input id="d-${k}" name="${k}" type="${type}" value="${esc(p.contact[k])}" placeholder="${esc(off ? 'Not shown on your site' : ph)}"><button type="button" data-clear="${k}" title="Remove from my site" ${p.contact[k] ? '' : 'disabled'}>Remove</button></div>${off ? '<div class="off-note">Removed from your site. Type it again to show it.</div>' : ''}</div>`; }).join('')}
            </div>
            <label style="margin-top:12px">Opening hours ${p.contact.hoursKnown ? '' : '<span class="small muted">(we could not find them: please fill them in)</span>'}</label>
            <label class="show-hours"><input type="checkbox" id="show-hours" ${p.contact.showHours ? 'checked' : ''}> Show opening hours on my site</label>
            <div class="hours${p.contact.showHours ? '' : ' is-off'}">${Object.entries(p.contact.hours).map(([d, h]) => `<div class="hrow"><b>${DAYS[d]}</b><label class="small"><input type="checkbox" data-open="${d}" ${h ? 'checked' : ''}> Open</label><input type="time" data-from="${d}" value="${esc(h?.[0] || '09:00')}" ${h ? '' : 'disabled'}><span>to</span><input type="time" data-to="${d}" value="${esc(h?.[1] || '18:00')}" ${h ? '' : 'disabled'}></div>`).join('')}</div>
            <button class="btn primary" style="margin-top:12px">Save my details</button> <span class="small" id="det-said"></span>
          </form>
        </div>
      </div>
    </div>
    <div class="grid g2" style="margin-top:14px;align-items:start">
      <div class="grid">
        <div class="panel"><h3>Your pages</h3>
          ${p.live.length ? `<p>Online now:</p>${p.live.map((l) => `<p><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a></p>`).join('')}` : ''}
          ${p.drafts.length ? `<p class="small muted">Drafts, for you to check. They carry our watermark until they are finished and online.</p><div style="display:flex;gap:8px;flex-wrap:wrap">${p.drafts.map((d) => `<a class="btn" href="${esc(d.url)}" target="_blank" rel="noopener">Open ${esc(d.label.toLowerCase())}</a>`).join('')}</div>
            ${p.approvedAt ? `<div class="notice" style="margin-top:10px">You approved this draft on ${esc(when(p.approvedAt))}. Thank you.</div>` : `<button class="btn good" id="approve" style="margin-top:12px">I'm happy with this draft</button>`}`
          : p.live.length ? '' : '<p class="muted">No draft yet. You will see it here as soon as it is ready.</p>'}
        </div>
        ${p.plan ? `<div class="panel"><h3>The plan</h3><p>${esc(p.plan.summary)}</p><p class="small"><b>Sections:</b> ${esc(p.plan.sections.join(' · '))}</p>
          ${p.plan.questions.length ? `<div class="notice small"><b>We would like to know:</b><br>${p.plan.questions.map(esc).join('<br>')}</div>` : ''}</div>` : ''}
      </div>
      <div class="grid">
        ${p.work.length ? `<div class="panel"><h3>What the team is doing</h3><div class="work">${p.work.map((t) => `<div><span>${esc(t.who)}: ${esc(t.what)}</span><span class="tag ${esc(t.status)}">${esc(t.status)}</span></div>`).join('')}</div></div>` : ''}
      </div>
    </div>`;
  window.scrollTo(0, y);
  wireProfile(p);
  // My business tabs.
  document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => {
    tab = b.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
    document.querySelectorAll('[data-body]').forEach((x) => (x.hidden = x.dataset.body !== tab));
  }));
  if (content) drawDash(); else call('/api/client/content').then((c) => { content = c; drawDash(); }).catch((e) => { document.getElementById('t-words').textContent = e.message; });
  const chat = document.getElementById('chat'); chat.scrollTop = chat.scrollHeight;
  // Computer or phone size for the preview.
  document.querySelectorAll('[data-size]').forEach((b) => (b.onclick = () => {
    size = b.dataset.size;
    document.getElementById('frame-wrap').className = `frame-wrap ${size}`;
    document.querySelectorAll('[data-size]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  document.querySelectorAll('[data-chip]').forEach((b) => (b.onclick = () => { const t = document.getElementById('txt'); t.value = b.dataset.chip; t.focus(); }));
  const txt = document.getElementById('txt'), said = () => document.getElementById('said');
  // Change it now: Arturs works on the draft while the client watches.
  document.getElementById('ask').onsubmit = async (e) => {
    e.preventDefault();
    const text = txt.value.trim();
    if (!text || !p.canChangeLive) return;
    try { draw(await call('/api/client/live', { text })); }
    catch (err) { said().textContent = err.message; }
  };
  document.getElementById('to-team').onclick = async () => {
    const text = txt.value.trim();
    if (!text) return;
    try { draw(await call('/api/client/message', { kind: 'suggestion', text })); said().textContent = 'Sent to the team. Thank you.'; }
    catch (err) { said().textContent = err.message; }
  };
  document.getElementById('to-dash').onclick = (e) => { e.preventDefault(); tab = 'photos'; document.querySelector('[data-tab="photos"]').click(); document.querySelector('.dash').scrollIntoView({ behavior: 'smooth' }); };
  // Arturs asked for a photo: upload it here, and he carries on with the request.
  const auGo = document.getElementById('au-go');
  if (auGo) {
    auGo.onclick = async () => {
      const f = document.getElementById('au-file').files[0], name = document.getElementById('au-name').value.trim(), role = document.getElementById('au-role').value;
      if (!f) return (said().textContent = 'Choose the photo first.');
      try {
        auGo.disabled = true; said().textContent = 'Uploading…';
        content = await call('/api/client/photos', { role, alt: name, dataUrl: await shrink(f) });
        draw(await call('/api/client/live', { text: `I have uploaded ${role === 'logo' ? 'our logo' : `a photo of ${name}`}. Please carry on.` }));
      } catch (err) { auGo.disabled = false; said().textContent = err.message; }
    };
    document.getElementById('au-similar').onclick = async () => { try { draw(await call('/api/client/live', { text: 'Use a similar photo, that is fine. Go ahead.' })); } catch (err) { said().textContent = err.message; } };
  }
  // While Arturs works, his steps update every 2 seconds; when he is done the page and the preview reload.
  clearInterval(poll);
  if (working) poll = setInterval(async () => {
    const { live } = await call('/api/client/live').catch(() => ({}));
    if (!live) return;
    if (live.state !== 'working') { clearInterval(poll); draw(await call('/api/client/project')); return; }
    const list = document.querySelector('.steps-live');
    if (list) list.innerHTML = (live.steps || []).map((st) => `<li>${st.done ? '<span class="tick">✓</span>' : '<span class="spin dark"></span>'}${esc(st.text)}</li>`).join('');
  }, 2000);
  // Opening hours: a closed day has no times.
  document.querySelectorAll('[data-open]').forEach((c) => (c.onchange = () => { const d = c.dataset.open; document.querySelector(`[data-from="${d}"]`).disabled = !c.checked; document.querySelector(`[data-to="${d}"]`).disabled = !c.checked; }));
  // Remove: the box is emptied; saving takes the detail off the site.
  document.querySelectorAll('[data-clear]').forEach((b) => (b.onclick = () => { const i = document.getElementById(`d-${b.dataset.clear}`); i.value = ''; i.placeholder = 'Will be removed when you save'; b.disabled = true; }));
  document.querySelectorAll('.field-x input').forEach((i) => (i.oninput = () => { i.nextElementSibling.disabled = !i.value.trim(); }));
  document.getElementById('show-hours').onchange = (e) => document.querySelector('.hours').classList.toggle('is-off', !e.target.checked);
  if (!p.profile) document.getElementById('who').textContent = p.signedInAs || '';
  document.getElementById('det').onsubmit = async (e) => {
    e.preventDefault();
    const said = document.getElementById('det-said');
    const body = Object.fromEntries(['phone', 'email', 'address', 'website', 'instagram', 'facebook', 'tiktok', 'whatsapp'].map((k) => [k, document.getElementById(`d-${k}`).value.trim()]));
    body.showHours = document.getElementById('show-hours').checked;
    body.hours = Object.fromEntries([...document.querySelectorAll('[data-open]')].map((c) => [c.dataset.open, c.checked ? [document.querySelector(`[data-from="${c.dataset.open}"]`).value, document.querySelector(`[data-to="${c.dataset.open}"]`).value] : null]));
    try { draw(await call('/api/client/details', body)); document.getElementById('det-said').textContent = 'Saved. Your pages show your details now.'; }
    catch (err) { said.style.color = '#b42318'; said.textContent = err.message; }
  };
  const ok = document.getElementById('approve');
  if (ok) ok.onclick = async () => { if (confirm('Tell the team you are happy with this draft?')) draw(await call('/api/client/approve', {})); };
}
// ---------- My profile ----------
const ROLES = ['Owner', 'Co-owner', 'Manager', 'Marketing', 'Staff', 'Other'];
const WAYS = { email: 'Email', phone: 'Phone call', whatsapp: 'WhatsApp' };
const LANGS = ['English', 'Latvian', 'Russian'];
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
function profileHtml(p) {
  const pf = p.profile, editing = !pf || profileOpen, co = pf?.company || {};
  const v = (k) => esc(pf?.[k] || ''), cv = (k) => esc(co[k] || '');
  const form = `<form id="pf">
      <div class="pf-sec"><b>About you</b></div>
      <div class="pf-grid">
        <div><label for="pf-name">Your name *</label><input id="pf-name" required maxlength="80" value="${v('fullName')}" placeholder="First and last name" autocomplete="name"></div>
        <div><label for="pf-role">Your role</label><select id="pf-role">${ROLES.map((r) => `<option ${pf?.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
        <div><label for="pf-lang">Language you prefer</label><select id="pf-lang">${LANGS.map((l) => `<option ${pf?.language === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><label for="pf-phone">Phone</label><input id="pf-phone" type="tel" maxlength="30" value="${v('phone')}" placeholder="+371 2000 0000" autocomplete="tel"></div>
        <div><label for="pf-email">Email for messages</label><input id="pf-email" type="email" maxlength="120" value="${v('contactEmail')}" placeholder="${esc(p.signedInAs)}" autocomplete="email"></div>
        <div><label for="pf-pref">Best way to reach you</label><select id="pf-pref">${Object.entries(WAYS).map(([k, l]) => `<option value="${k}" ${pf?.preferred === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
      <div class="pf-sec"><b>Your company</b> <span class="small muted">(optional now; needed for invoices later)</span></div>
      <div class="pf-grid">
        <div><label for="pf-legal">Company name</label><input id="pf-legal" maxlength="120" value="${cv('legalName')}" placeholder="SIA Example" autocomplete="organization"></div>
        <div><label for="pf-reg">Registration number</label><input id="pf-reg" maxlength="30" value="${cv('regNumber')}" placeholder="40003000000"></div>
        <div><label for="pf-street">Billing address</label><input id="pf-street" maxlength="120" value="${cv('street')}" placeholder="Street and number" autocomplete="street-address"></div>
        <div><label for="pf-city">City</label><input id="pf-city" maxlength="60" value="${cv('city')}" placeholder="Rīga" autocomplete="address-level2"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div><label for="pf-post">Postcode</label><input id="pf-post" maxlength="15" value="${cv('postcode')}" placeholder="LV-1010" autocomplete="postal-code"></div><div><label for="pf-country">Country</label><input id="pf-country" maxlength="60" value="${esc(co.country || 'Latvia')}" autocomplete="country-name"></div></div>
      </div>
      <div style="margin-top:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn primary">${pf ? 'Save profile' : 'Save and continue'}</button>${pf ? '<button type="button" class="btn" id="pf-cancel">Cancel</button>' : ''}<span id="pf-said"></span></div>
    </form>
    ${pf && !p.agencyView ? `<form id="pw" style="margin-top:18px;border-top:1px solid #eef1f5;padding-top:14px">
      <div class="pf-sec" style="margin-top:0"><b>Change password</b></div>
      <div class="pf-grid">
        <div><label for="pw-now">Current password</label><input id="pw-now" type="password" autocomplete="current-password" required></div>
        <div><label for="pw-new">New password</label><input id="pw-new" type="password" autocomplete="new-password" minlength="10" required></div>
        <div><label for="pw-again">New password again</label><input id="pw-again" type="password" autocomplete="new-password" minlength="10" required></div>
      </div>
      <div class="small muted" style="margin-top:4px">At least 10 characters.</div>
      <div style="margin-top:10px"><button class="btn">Change password</button> <span id="pw-said"></span></div>
    </form>
    <div id="mfa-box" style="margin-top:18px;border-top:1px solid #eef1f5;padding-top:14px"></div>` : ''}`;
  if (!pf) return `<div class="panel setup" style="margin-top:14px"><h3 style="margin:0">Welcome! First, set up your profile</h3><p class="small muted" style="margin:4px 0 0">So we know who we are working with and how to reach you. You can change it any time, and you will see it here whenever you sign in.</p>${form}</div>`;
  const line = [pf.role, pf.phone, `prefers ${{ email: 'email', phone: 'a phone call', whatsapp: 'WhatsApp' }[pf.preferred] || 'email'}`, pf.language].filter(Boolean).join(' · ');
  const company = [co.legalName, co.regNumber && `reg. ${co.regNumber}`, [co.street, co.city, co.postcode].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  return `<div class="panel" style="margin-top:14px"><div class="profile-card"><div class="avatar">${esc(initials(pf.fullName))}</div><div class="profile-sum"><b>${esc(pf.fullName)}</b><div class="small muted">${esc(line)}</div><div class="small muted">${esc(company || 'No company details yet')}</div></div>${editing ? '' : '<button class="btn" id="pf-edit">Edit profile</button>'}</div>${editing ? form : ''}</div>`;
}
function wireProfile(p) {
  if (p.profile) document.getElementById('who').textContent = `Hello, ${p.profile.fullName.split(' ')[0]}`;
  const edit = document.getElementById('pf-edit');
  if (edit) edit.onclick = () => { profileOpen = true; draw(p); };
  const cancel = document.getElementById('pf-cancel');
  if (cancel) cancel.onclick = () => { profileOpen = false; draw(p); };
  const pw = document.getElementById('pw');
  if (pw) pw.onsubmit = async (e) => {
    e.preventDefault();
    const said = document.getElementById('pw-said'), next = document.getElementById('pw-new').value;
    if (next !== document.getElementById('pw-again').value) return note(said, 'The two new passwords are not the same.', true);
    try { await call('/api/client/password', { current: document.getElementById('pw-now').value, next }); pw.reset(); note(said, 'Password changed. Use it next time you sign in.'); }
    catch (err) { note(said, err.message, true); }
  };
  drawMfa();
  const form = document.getElementById('pf');
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const val = (id) => document.getElementById(id).value;
    const said = document.getElementById('pf-said');
    try {
      note(said, 'Saving…');
      await call('/api/client/profile', { fullName: val('pf-name'), role: val('pf-role'), language: val('pf-lang'), phone: val('pf-phone'), contactEmail: val('pf-email'), preferred: val('pf-pref'),
        company: { legalName: val('pf-legal'), regNumber: val('pf-reg'), street: val('pf-street'), city: val('pf-city'), postcode: val('pf-post'), country: val('pf-country') } });
      profileOpen = false;
      draw(await call('/api/client/project'));
    } catch (err) { note(said, err.message, true); }
  };
}

// ---------- My business ----------
const reloadSite = () => { const f = document.getElementById('site'); if (f) f.src = `/client/preview/website?v=${Date.now()}`; };
// Two-step login: the client's own choice. Set up with an authenticator app (QR code), then a code at every sign-in.
async function drawMfa(setup = null) {
  const box = document.getElementById('mfa-box');
  if (!box) return;
  const { enabled } = await call('/api/client/mfa').catch(() => ({ enabled: false }));
  box.innerHTML = `<div class="pf-sec" style="margin-top:0"><b>Two-step login</b> ${enabled ? '<span class="saved">On</span>' : ''}</div>
    ${enabled
      ? `<p class="small muted">Every sign-in asks for a code from your authenticator app as well as your password.</p>
         <form id="mfa-off" class="pf-grid"><div><label for="mo-pw">Password</label><input id="mo-pw" type="password" autocomplete="current-password" required></div><div><label for="mo-code">Code from the app</label><input id="mo-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div></form>
         <div style="margin-top:10px"><button class="btn" form="mfa-off">Turn off</button> <span id="mfa-said"></span></div>`
      : setup
        ? `<p class="small">1. Scan this code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), or type the key.</p>
           <img src="${setup.qr}" alt="QR code for your authenticator app" width="180" height="180" style="display:block;margin:6px 0">
           <p class="small muted">Key: <code>${esc(setup.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p>
           <form id="mfa-on"><label for="mf-code">2. Type the 6-digit code it shows</label><input id="mf-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required style="max-width:160px"></form>
           <div style="margin-top:10px"><button class="btn primary" form="mfa-on">Turn on</button> <span id="mfa-said"></span></div>`
        : `<p class="small muted">Extra protection: besides your password, a code from an app on your phone. Recommended.</p><button class="btn" id="mfa-start">Set up two-step login</button>`}`;
  const start = document.getElementById('mfa-start');
  if (start) start.onclick = async () => drawMfa(await call('/api/client/mfa/setup', {}));
  const on = document.getElementById('mfa-on');
  if (on) on.onsubmit = async (e) => { e.preventDefault(); try { await call('/api/client/mfa/confirm', { code: document.getElementById('mf-code').value }); drawMfa(); } catch (err) { note(document.getElementById('mfa-said'), err.message, true); } };
  const off = document.getElementById('mfa-off');
  if (off) off.onsubmit = async (e) => { e.preventDefault(); try { await call('/api/client/mfa/disable', { password: document.getElementById('mo-pw').value, code: document.getElementById('mo-code').value }); drawMfa(); } catch (err) { note(document.getElementById('mfa-said'), err.message, true); } };
}
function note(el, text, bad = false) { el.className = bad ? 'err-t' : 'saved'; el.textContent = text; }
async function save(path, body, said) {
  note(said, 'Saving…');
  try { content = await call(path, body); menuEdit = null; drawDash(); reloadSite(); const n = document.getElementById(said.id); if (n) note(n, 'Saved. Your website shows it now.'); }
  catch (err) { note(said, err.message, true); }
}
function drawDash() {
  drawPlans();
  drawBookings(); drawWords(); drawMenu(); drawPhotos();
}
// ---------- Plans and payment ----------
const eur = (n) => `€${Number(n).toFixed(2)}`;
function drawPlans() {
  const el = document.getElementById('t-plans');
  if (!el) return;
  if (!plansData) { call('/api/client/plans').then((d) => { plansData = d; drawPlans(); }).catch((e) => { el.textContent = e.message; }); return; }
  const d = plansData, cur = d.current && d.current.status !== 'cancelled' ? d.current : null;
  const card = ([id, p]) => {
    const mine = cur?.id === id;
    return `<div class="plan${mine ? ' current' : p.popular ? ' popular' : ''}">
      ${mine ? `<span class="ribbon">${cur.status === 'active' ? 'Your plan' : 'Requested'}</span>` : p.popular ? '<span class="ribbon">Most chosen</span>' : ''}
      <h4>${esc(p.name)}</h4><div class="price">${eur(p.price)} <small>/ month</small></div>
      <div class="small muted">${esc(p.blurb)}</div>
      <ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${mine ? `<button class="btn" disabled>${cur.status === 'active' ? 'Your current plan' : 'Waiting for the team'}</button>` : `<button class="btn ${p.popular ? 'primary' : ''}" data-plan="${id}">${cur ? `Switch to ${esc(p.name)}` : `Choose ${esc(p.name)}`}</button>`}
    </div>`;
  };
  const quote = (q) => `<div class="quote"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>One-time project</b><span class="st ${q.status === 'accepted' ? 'confirmed' : q.status === 'declined' ? 'declined' : 'waiting'}">${esc({ requested: 'waiting for our quote', quoted: 'quote ready', accepted: 'accepted', declined: 'declined' }[q.status] || q.status)}</span></div>
      <div class="small muted" style="margin-top:4px">${esc(q.needs)}${q.budget ? ` · budget ${esc(q.budget)}` : ''}${q.deadline ? ` · by ${esc(q.deadline)}` : ''}</div>
      ${q.price ? `<div style="margin-top:8px"><span class="price" style="font-size:22px">${eur(q.price)}</span> <span class="small muted">one-time</span><div class="small" style="margin-top:4px">${esc(q.description)}</div></div>` : ''}
      ${q.status === 'quoted' ? `<div style="display:flex;gap:8px;margin-top:10px"><button class="btn good" data-quote="${q.id}" data-accept="1">Accept quote</button><button class="btn" data-quote="${q.id}" data-accept="0">Decline</button></div>` : ''}
      ${q.status === 'accepted' ? '<div class="small" style="margin-top:8px;color:#1d6b43">Thank you! We will send you the payment details and start.</div>' : ''}</div>`;
  el.className = '';
  el.innerHTML = `
    <p style="margin-top:0">Choose a monthly plan, or ask for a one-time project priced for what you need. You can change your plan at any time.</p>
    <div class="plans">${Object.entries(d.plans).map(card).join('')}
      <div class="plan custom"><h4>One-time project</h4><div class="price" style="font-size:22px">Custom <small>price</small></div>
        <div class="small muted">Priced on what you need. Tell us, and we send you a quote.</div>
        <form id="q-form" style="display:grid;gap:6px;flex:1">
          <textarea id="q-needs" rows="4" maxlength="2000" placeholder="What do you need? For example: a website with an online shop for our cakes" style="width:100%;font:inherit;padding:8px;border:1px solid #cfd6e0;border-radius:8px;box-sizing:border-box" required></textarea>
          <input id="q-budget" maxlength="60" placeholder="Budget (optional)" style="font:inherit;padding:8px;border:1px solid #cfd6e0;border-radius:8px">
          <input id="q-when" maxlength="60" placeholder="When do you need it? (optional)" style="font:inherit;padding:8px;border:1px solid #cfd6e0;border-radius:8px">
          <button class="btn primary" style="margin-top:auto">Ask for a quote</button><span id="q-said" class="small"></span>
        </form></div>
    </div>
    <div class="pay-note"><svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true"><rect x="1" y="1" width="32" height="22" rx="4" fill="#0a6c96"/><rect x="1" y="6" width="32" height="4" fill="#06445f"/><rect x="5" y="15" width="10" height="3" rx="1.5" fill="#cfe3ee"/></svg><div style="flex:1;min-width:220px"><b>Payment</b><div class="small muted">${cur ? `${esc(d.plans[cur.id].name)}, ${eur(d.plans[cur.id].price)} a month: ${cur.status === 'active' ? 'active and paid. Thank you!' : 'the team confirms your plan and sends you the payment details.'}` : 'Online card payment is coming soon. Until then the team sends you the payment details when you choose a plan.'}</div></div><button class="btn" disabled title="Coming soon">Pay by card · soon</button></div>
    ${d.quotes.length ? `<h3 style="margin:18px 0 0">Your quotes</h3>${d.quotes.map(quote).join('')}` : ''}`;
  el.querySelectorAll('[data-plan]').forEach((b) => (b.onclick = async () => {
    const p = d.plans[b.dataset.plan];
    if (!confirm(`Choose ${p.name} for ${eur(p.price)} a month? The team confirms it and sends you the payment details.`)) return;
    try { plansData = await call('/api/client/plans', { plan: b.dataset.plan }); drawPlans(); } catch (err) { alert(err.message); }
  }));
  el.querySelectorAll('[data-quote]').forEach((b) => (b.onclick = async () => {
    try { plansData = await call(`/api/client/quotes/${b.dataset.quote}`, { accept: b.dataset.accept === '1' }); drawPlans(); } catch (err) { alert(err.message); }
  }));
  document.getElementById('q-form').onsubmit = async (e) => {
    e.preventDefault();
    try { plansData = await call('/api/client/quotes', { needs: document.getElementById('q-needs').value, budget: document.getElementById('q-budget').value, deadline: document.getElementById('q-when').value }); drawPlans(); }
    catch (err) { note(document.getElementById('q-said'), err.message, true); }
  };
}

// ---------- Bookings ----------
const niceDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
async function loadBookings() { bookingsData = await call('/api/client/bookings'); drawBookings(); }
function drawBookings() {
  const el = document.getElementById('t-bookings');
  if (!el) return;
  if (!bookingsData) { loadBookings().catch((e) => { el.textContent = e.message; }); return; }
  const d = bookingsData, st = d.settings;
  const row = (b, past) => `<div class="bk">
      <div class="bk-when"><b>${b.date ? esc(niceDay(b.date)) : esc(b.when_text || '')}</b>${b.time ? `<span class="muted">${esc(b.time)} · ${esc(b.guests)} ${Number(b.guests) === 1 ? 'guest' : 'guests'}</span>` : ''}</div>
      <div class="bk-who"><b>${esc(b.name)}</b> <span class="st ${esc(b.status)}">${esc(b.status)}</span><div class="small muted">${esc([b.phone, b.email].filter(Boolean).join(' · ') || b.contact || '')}${b.message ? ` · “${esc(b.message)}”` : ''}</div>${b.notify_error ? `<div class="small" style="color:#b42318">Email problem: ${esc(b.notify_error)}</div>` : ''}</div>
      <div class="bk-act">${past ? '' : b.status === 'waiting' ? `<button class="ok" data-bk="${b.id}" data-a="confirm">Confirm</button><button class="x" data-bk="${b.id}" data-a="decline">Decline</button>` : b.status === 'confirmed' ? `<button class="x" data-bk="${b.id}" data-a="cancel">Cancel</button>` : ''}</div>
    </div>`;
  const waiting = d.upcoming.filter((b) => b.status === 'waiting').length;
  el.className = '';
  el.innerHTML = `
    ${!d.live ? '<div class="notice" style="margin-top:0">Online bookings start once your website is published. You can set everything up now.</div>' : ''}
    <p style="margin-top:0">${waiting ? `<b>${waiting} ${waiting === 1 ? 'request waits' : 'requests wait'} for your answer.</b> ` : ''}New requests are emailed to <b>${esc(d.notifyTo || 'nobody yet: add an email in the settings below')}</b> with Confirm and Decline buttons. The guest is emailed when you answer.</p>
    <h3 style="margin:14px 0 4px">Coming up</h3>
    ${d.upcoming.map((b) => row(b, false)).join('') || '<p class="muted">No bookings yet.</p>'}
    ${d.past.length ? `<details style="margin-top:12px"><summary class="small">Last 30 days (${d.past.length})</summary>${d.past.map((b) => row(b, true)).join('')}</details>` : ''}
    <h3 style="margin:22px 0 4px">Settings</h3>
    <form id="bk-set">
      <label class="switch"><input type="checkbox" id="bs-on" ${st.enabled ? 'checked' : ''}> Take bookings online</label>
      <label class="switch"><input type="checkbox" id="bs-auto" ${st.autoConfirm ? 'checked' : ''}> Confirm every request automatically (no need to answer each one)</label>
      <div class="bk-set" style="margin-top:8px">
        <div><label for="bs-email">Send booking requests to</label><input type="email" id="bs-email" maxlength="120" value="${esc(st.notifyEmail)}" placeholder="${esc(d.notifyTo || 'bookings@yourplace.lv')}"></div>
        <div><label for="bs-slot">Bookings per time slot</label><input type="number" id="bs-slot" min="0" max="200" value="${esc(st.maxPerSlot)}"><div class="small muted">0 = no limit</div></div>
        <div><label for="bs-max">Largest group online</label><input type="number" id="bs-max" min="1" max="100" value="${esc(st.maxGuests || d.maxGuestsDefault)}"></div>
        <div><label for="bs-notice">Hours of notice needed</label><input type="number" id="bs-notice" min="0" max="72" value="${esc(st.minNoticeHours)}"></div>
        <div><label for="bs-keep">Delete bookings after (days)</label><input type="number" id="bs-keep" min="30" max="730" value="${esc(st.keepDays)}"><div class="small muted">Guests' details are kept no longer than this.</div></div>
      </div>
      <div style="margin-top:12px"><button class="btn primary">Save booking settings</button> <span id="bs-said"></span></div>
    </form>`;
  el.querySelectorAll('[data-bk]').forEach((b) => (b.onclick = async () => {
    const a = b.dataset.a;
    const note = a === 'confirm' ? '' : prompt(a === 'decline' ? 'A note for the guest (optional), for example "We are full that evening".' : 'Why you cancel, for the guest (optional).');
    if (note === null) return;
    b.disabled = true;
    try { bookingsData = await call(`/api/client/bookings/${b.dataset.bk}`, { action: a, note }); drawBookings(); }
    catch (err) { b.disabled = false; alert(err.message); }
  }));
  document.getElementById('bk-set').onsubmit = async (e) => {
    e.preventDefault();
    const v = (id) => document.getElementById(id).value, said = document.getElementById('bs-said');
    try {
      note(said, 'Saving…');
      bookingsData = await call('/api/client/booking-settings', { enabled: document.getElementById('bs-on').checked, autoConfirm: document.getElementById('bs-auto').checked, notifyEmail: v('bs-email'), maxPerSlot: v('bs-slot'), maxGuests: v('bs-max'), minNoticeHours: v('bs-notice'), keepDays: v('bs-keep') });
      drawBookings(); reloadSite(); note(document.getElementById('bs-said'), 'Saved.');
    } catch (err) { note(said, err.message, true); }
  };
}
function drawWords() {
  const c = content, el = document.getElementById('t-words');
  if (!el) return;
  el.className = '';
  el.innerHTML = `
    <p class="small muted" style="margin-top:0">Write your own words where you want them. A box you leave empty shows what we wrote (in grey).</p>
    <label for="w-name">Business name on the site</label>
    <input type="text" id="w-name" maxlength="60" value="${esc(c.name)}" placeholder="${esc(c.nameOurs)}">
    <div class="words-grid">${c.texts.map((t) => `<div><label for="w-${t.key}">${esc(t.label)}</label>${t.max > 120
      ? `<textarea id="w-${t.key}" data-text="${t.key}" rows="3" maxlength="${t.max}" placeholder="${esc(t.ours)}">${esc(t.mine)}</textarea>`
      : `<input type="text" id="w-${t.key}" data-text="${t.key}" maxlength="${t.max}" value="${esc(t.mine)}" placeholder="${esc(t.ours)}">`}</div>`).join('')}</div>
    ${c.signatures.length ? `<label style="margin-top:14px">Your favourites (the ${c.signatures.length} big cards)</label><div class="sig-grid">${c.signatures.map((x, i) => `<div class="sig-card"><label class="small" for="s-t-${i}">Name</label><input type="text" id="s-t-${i}" data-sig="${i}" data-f="title" maxlength="50" value="${esc(x.mine.title)}" placeholder="${esc(x.ours.title)}"><label class="small" for="s-x-${i}">Words</label><textarea id="s-x-${i}" data-sig="${i}" data-f="text" rows="3" maxlength="200" placeholder="${esc(x.ours.text)}">${esc(x.mine.text)}</textarea><label class="small" for="s-p-${i}">Price</label><input type="text" id="s-p-${i}" data-sig="${i}" data-f="price" maxlength="20" value="${esc(x.mine.price)}" placeholder="${esc(x.ours.price || 'for example €4.50')}"></div>`).join('')}</div>` : ''}
    <div style="margin-top:14px"><button class="btn primary" id="w-save">Save name and words</button> <span id="w-said"></span></div>`;
  document.getElementById('w-save').onclick = () => {
    const copy = Object.fromEntries([...el.querySelectorAll('[data-text]')].map((i) => [i.dataset.text, i.value]));
    const signatures = c.signatures.map((_, i) => Object.fromEntries([...el.querySelectorAll(`[data-sig="${i}"]`)].map((f) => [f.dataset.f, f.value])));
    save('/api/client/texts', { name: document.getElementById('w-name').value, copy, signatures }, document.getElementById('w-said'));
  };
}
function drawMenu() {
  const el = document.getElementById('t-menu');
  if (!el) return;
  if (!menuEdit) menuEdit = JSON.parse(JSON.stringify(content.menu.length ? content.menu : [{ category: '', items: [{ name: '', desc: '', price: null }] }]));
  el.className = '';
  el.innerHTML = `
    ${content.menuIsSample ? '<div class="notice small" style="margin-top:0">This is the sample menu we wrote. Change it to your real one, with your prices, and save.</div>' : `<p class="small muted" style="margin-top:0">Your ${esc(content.menuLabel)}, in sections. Prices in euro, for example 4.50.</p>`}
    ${menuEdit.map((sec, si) => `<div class="menu-sec">
      <div class="menu-sec-head"><input type="text" data-cat="${si}" maxlength="60" placeholder="Section name, for example Coffee" value="${esc(sec.category)}"><button type="button" class="x" data-delsec="${si}">Remove section</button></div>
      ${sec.items.map((it, ii) => `<div class="menu-item"><input type="text" data-item="${si}.${ii}" data-f="name" maxlength="80" placeholder="Name" value="${esc(it.name)}" aria-label="Name"><input class="desc" type="text" data-item="${si}.${ii}" data-f="desc" maxlength="200" placeholder="A few words (optional)" value="${esc(it.desc || '')}" aria-label="Description"><input type="text" inputmode="decimal" data-item="${si}.${ii}" data-f="price" placeholder="Price" value="${it.price == null ? '' : esc(it.price)}" aria-label="Price"><button type="button" class="x" data-delitem="${si}.${ii}" aria-label="Remove ${esc(it.name || 'item')}">✕</button></div>`).join('')}
      <button type="button" class="btn small" data-additem="${si}">+ Add item</button>
    </div>`).join('')}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button type="button" class="btn" id="m-addsec">+ Add section</button><button type="button" class="btn primary" id="m-save">Save menu</button><span id="m-said"></span></div>`;
  const sync = () => {
    el.querySelectorAll('[data-cat]').forEach((i) => (menuEdit[i.dataset.cat].category = i.value));
    el.querySelectorAll('[data-item]').forEach((i) => { const [a, b] = i.dataset.item.split('.'); menuEdit[a].items[b][i.dataset.f] = i.value; });
  };
  el.querySelectorAll('[data-additem]').forEach((b) => (b.onclick = () => { sync(); menuEdit[b.dataset.additem].items.push({ name: '', desc: '', price: null }); drawMenu(); }));
  el.querySelectorAll('[data-delitem]').forEach((b) => (b.onclick = () => { sync(); const [a, i] = b.dataset.delitem.split('.'); menuEdit[a].items.splice(i, 1); drawMenu(); }));
  el.querySelectorAll('[data-delsec]').forEach((b) => (b.onclick = () => { sync(); if (confirm('Remove this whole section?')) { menuEdit.splice(b.dataset.delsec, 1); drawMenu(); } }));
  document.getElementById('m-addsec').onclick = () => { sync(); menuEdit.push({ category: '', items: [{ name: '', desc: '', price: null }] }); drawMenu(); };
  document.getElementById('m-save').onclick = () => {
    sync();
    const said = document.getElementById('m-said');
    const bad = menuEdit.flatMap((c) => c.items).find((i) => String(i.price ?? '').trim() && Number.isNaN(Number(String(i.price).replace(',', '.').replace(/[€\s]/g, ''))));
    if (bad) return note(said, `The price of "${bad.name || 'an item'}" should be a number, for example 4.50.`, true);
    const menu = menuEdit.map((c) => ({ category: c.category.trim(), items: c.items.filter((i) => String(i.name).trim()).map((i) => ({ name: i.name.trim(), desc: (i.desc || '').trim(), price: String(i.price ?? '').trim() === '' ? null : Number(String(i.price).replace(',', '.').replace(/[€\s]/g, '')), tags: i.tags || [] })) })).filter((c) => c.items.length);
    if (menu.some((c) => !c.category)) return note(said, 'Give every section a name, for example Coffee.', true);
    save('/api/client/menu', { menu }, said);
  };
}
// Photos are made smaller on the phone or computer before they are sent.
const shrink = (file) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => { const k = Math.min(1, 1800 / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); resolve(cv.toDataURL('image/jpeg', 0.84)); URL.revokeObjectURL(img.src); };
  img.onerror = () => reject(new Error('That file is not a photo.'));
  img.src = URL.createObjectURL(file);
});
function drawPhotos() {
  const c = content, el = document.getElementById('t-photos');
  if (!el) return;
  el.className = '';
  el.innerHTML = `
    ${(() => { const logo = c.photos.find((ph) => ph.role === 'logo'); return `<div class="logo-box">${logo ? `<img src="${esc(logo.src)}" alt="Your logo">` : '<div class="muted small" style="width:120px">No logo yet</div>'}<div style="flex:1;min-width:200px"><b>Your logo</b><div class="small muted">It shows at the top of your website instead of your name. A PNG with a see-through background looks best.</div></div><label class="btn" style="margin:0;cursor:pointer">${logo ? 'Change logo' : 'Upload logo'}<input type="file" id="logo-file" accept="image/png,image/jpeg,image/webp" hidden></label>${logo ? `<button type="button" class="x" data-delphoto="${logo.id}">Remove</button>` : ''}</div>`; })()}
    <p class="small muted" style="margin-top:0">Your own photos go on your website where they fit: the opening photo first, your dishes on the menu, inside and outside in their sections. ${c.photos.length} of ${c.maxPhotos}.</p>
    <div class="up-row">
      <div><label for="p-role">This photo is</label><select id="p-role">${Object.entries(c.roles).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
      <div><label for="p-alt" id="p-alt-l">What is in it (optional)</label><input type="text" id="p-alt" maxlength="120" placeholder="For example: our terrace in summer"></div>
      <div><label for="p-file">Photo files</label><input type="file" id="p-file" accept="image/jpeg,image/png,image/webp" multiple></div>
      <div><button class="btn primary" id="p-up">Upload</button></div>
    </div>
    <div id="p-said" style="margin-top:6px"></div>
    <div class="photo-grid">${c.photos.map((ph) => `<div class="photo-card"><img src="${esc(ph.src)}" alt="${esc(ph.alt)}" loading="lazy"><div><b>${esc((c.roles[ph.role] || ph.role).split(' (')[0])}</b><span class="muted">${esc(ph.alt && ph.alt !== c.roles[ph.role] ? ph.alt : '')}</span><button type="button" class="x" data-delphoto="${ph.id}" style="margin-top:auto">Remove</button></div></div>`).join('') || '<p class="muted">No photos of yours yet.</p>'}</div>`;
  const role = document.getElementById('p-role');
  role.onchange = () => { document.getElementById('p-alt-l').textContent = role.value === 'menu' ? 'Name of the dish or service' : 'What is in it (optional)'; document.getElementById('p-alt').placeholder = role.value === 'menu' ? 'Exactly as on your menu, for example Cinnamon bun' : 'For example: our terrace in summer'; };
  document.getElementById('p-up').onclick = async () => {
    const files = [...document.getElementById('p-file').files], said = document.getElementById('p-said');
    if (!files.length) return note(said, 'Choose one or more photos first.', true);
    try {
      for (const [i, f] of files.entries()) {
        note(said, `Uploading ${i + 1} of ${files.length}…`);
        content = await call('/api/client/photos', { role: role.value, alt: document.getElementById('p-alt').value, dataUrl: await shrink(f) });
      }
      drawPhotos(); reloadSite(); note(document.getElementById('p-said'), `Uploaded ${files.length === 1 ? 'your photo' : `${files.length} photos`}. Your website shows ${files.length === 1 ? 'it' : 'them'} now.`);
    } catch (err) { note(document.getElementById('p-said'), err.message, true); }
  };
  document.getElementById('logo-file').onchange = async (e) => {
    const f = e.target.files[0], said = document.getElementById('p-said');
    if (!f) return;
    try {
      note(said, 'Uploading your logo…');
      const old = c.photos.find((ph) => ph.role === 'logo');
      // A logo keeps its see-through background: PNG files are sent as they are when small enough.
      const dataUrl = f.type === 'image/png' && f.size < 1_500_000 ? await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); }) : await shrink(f);
      content = await call('/api/client/photos', { role: 'logo', alt: 'Logo', dataUrl });
      if (old) content = await call(`/api/client/photos/${old.id}/remove`, {});
      drawPhotos(); reloadSite(); note(document.getElementById('p-said'), 'Your logo is on your website now.');
    } catch (err) { note(document.getElementById('p-said'), err.message, true); }
  };
  el.querySelectorAll('[data-delphoto]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Remove this photo from your website?')) return;
    try { content = await call(`/api/client/photos/${b.dataset.delphoto}/remove`, {}); drawPhotos(); reloadSite(); note(document.getElementById('p-said'), 'Removed. Your website no longer shows it.'); }
    catch (err) { note(document.getElementById('p-said'), err.message, true); }
  }));
}
document.getElementById('out').onclick = async () => { await fetch('/api/client/logout', { method: 'POST' }); location.href = '/client'; };
call('/api/client/project').then(draw).catch((e) => { view.textContent = e.message; });
