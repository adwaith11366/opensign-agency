/* OpenSign Studio chatbot widget for client sites.
   <script src="/widget/chatbot.js" data-site="client-slug" defer></script> */
(() => {
  const script = document.currentScript;
  const site = script && script.dataset.site;
  if (!site) return;
  const base = new URL(script.src).origin;
  const history = [];

  const css = `
  .osw-btn{position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;border:0;background:#1d2433;color:#fff;font:600 22px system-ui;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:99998}
  .osw-box{position:fixed;right:20px;bottom:88px;width:min(360px,calc(100vw - 40px));height:480px;background:#fff;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.25);display:none;flex-direction:column;overflow:hidden;font:14px system-ui,sans-serif;color:#1d2433;z-index:99999}
  .osw-box.open{display:flex}
  .osw-head{background:#1d2433;color:#fff;padding:12px 14px;font-weight:600}
  .osw-msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
  .osw-m{max-width:85%;padding:8px 11px;border-radius:12px;white-space:pre-wrap;line-height:1.4}
  .osw-u{align-self:flex-end;background:#2456d6;color:#fff}
  .osw-a{align-self:flex-start;background:#f0f2f6}
  .osw-f{display:flex;border-top:1px solid #e2e6ec}
  .osw-f input{flex:1;border:0;padding:12px;font:inherit;outline:none}
  .osw-f button{border:0;background:none;color:#2456d6;font-weight:600;padding:0 14px;cursor:pointer}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.className = 'osw-btn';
  btn.setAttribute('aria-label', 'Chat with us');
  btn.textContent = '?';
  const box = document.createElement('div');
  box.className = 'osw-box';
  box.innerHTML = '<div class="osw-head"></div><div class="osw-msgs"></div><form class="osw-f"><input placeholder="Ask about hours, menu, booking..." maxlength="1000"><button>Send</button></form>';
  document.body.append(btn, box);
  const msgs = box.querySelector('.osw-msgs');
  const input = box.querySelector('input');

  const add = (cls, text) => {
    const d = document.createElement('div');
    d.className = `osw-m ${cls}`;
    d.textContent = text;
    msgs.appendChild(d);
    msgs.scrollTop = msgs.scrollHeight;
    return d;
  };

  fetch(`${base}/api/public/chat/${site}`)
    .then((r) => r.json())
    .then((info) => {
      box.querySelector('.osw-head').textContent = info.business_name || 'Chat';
      if (info.greeting) add('osw-a', info.greeting);
    })
    .catch(() => {});

  btn.onclick = () => {
    box.classList.toggle('open');
    if (box.classList.contains('open')) input.focus();
  };
  box.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    add('osw-u', text);
    const wait = add('osw-a', '...');
    try {
      const r = await fetch(`${base}/api/public/chat/${site}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history }),
      });
      const data = await r.json();
      wait.textContent = data.reply || data.error || 'Sorry, something went wrong.';
      history.push({ role: 'user', content: text }, { role: 'assistant', content: wait.textContent });
    } catch {
      wait.textContent = 'Sorry, the chat is offline right now.';
    }
  };
})();
