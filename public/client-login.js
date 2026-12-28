// Sign-in: the password first; when two-step login is on, then the 6-digit code from the authenticator app.
let ticket = null;
const err = document.getElementById('err');
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  const res = ticket
    ? await post('/api/client/login/mfa', { ticket, code: document.getElementById('code').value })
    : await post('/api/client/login', { email: document.getElementById('u').value, password: document.getElementById('p').value });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.mfa) {
    ticket = body.ticket;
    document.getElementById('mfa').hidden = false;
    for (const id of ['u', 'p']) document.getElementById(id).disabled = true;
    document.getElementById('code').required = true;
    document.getElementById('code').focus();
    return;
  }
  if (res.ok) { location.href = '/client'; return; }
  // An expired sign-in starts again from the password.
  if (ticket && /expired/.test(body.error || '')) { ticket = null; document.getElementById('mfa').hidden = true; for (const id of ['u', 'p']) document.getElementById(id).disabled = false; }
  err.textContent = body.error || 'Sign-in failed';
});
