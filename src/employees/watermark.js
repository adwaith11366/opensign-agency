// The agency's mark on every demo and draft page: a watermark with its name and email across the page,
// a copyright line, and guards that make copying the concept awkward (no right-click, saving, printing or
// selecting, and it refuses to run on any other website). A determined person can still get round guards
// in a browser; the watermark, the notice and the copyright are what stay with a copy.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The addresses where the agency's own pages run (demo pages refuse to run anywhere else). */
export const agencyHost = () => [process.env.PUBLIC_URL, process.env.RENDER_EXTERNAL_URL].map((u) => { try { return new URL(u).hostname; } catch { return null; } }).filter(Boolean).join(' ');

export const AGENCY = () => ({ name: process.env.AGENCY_NAME || 'OpenSign AI', email: process.env.AGENCY_EMAIL || 'openstudio.riga@gmail.com' });

/** The tile behind the watermark: the agency's name and email, turned, in light text with a dark edge. */
function tile({ name, email }) {
  const line = `${name} · ${email} · concept, not licensed`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='860' height='360'><g transform='rotate(-24 430 180)' font-family='Arial, sans-serif' font-size='17' font-weight='700' fill='white' fill-opacity='0.55' stroke='black' stroke-opacity='0.35' stroke-width='0.6'><text x='40' y='150'>${esc(line)}</text><text x='300' y='330'>${esc(line)}</text></g></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

/**
 * HTML for the end of <body> on a demo page. host: the agency's own address (the page refuses to run elsewhere).
 */
export function demoGuard({ host = '', business = '' } = {}) {
  const a = AGENCY();
  const year = new Date().getFullYear();
  const notice = `This concept for ${business || 'this business'} was designed by ${a.name} (${a.email}). Design, text, code and layout © ${year} ${a.name}. It may not be copied, saved or used without a signed agreement.`;
  const css = `.os-wm{position:fixed;inset:0;z-index:2147483000;pointer-events:none;background-image:${tile(a)};background-repeat:repeat;opacity:.22;mix-blend-mode:normal}
.os-wm-note{position:fixed;left:12px;bottom:12px;z-index:2147483001;pointer-events:none;font:600 11px/1.3 Arial,sans-serif;color:#fff;background:rgba(0,0,0,.55);padding:5px 9px;border-radius:6px;max-width:60vw}
body.os-guarded{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
body.os-guarded input,body.os-guarded textarea,body.os-guarded select{-webkit-user-select:text;user-select:text}
body.os-guarded img,body.os-guarded video{-webkit-user-drag:none;pointer-events:auto}
@media print{body>*:not(.os-print){display:none!important}.os-print{display:block!important;font:16px/1.5 Arial,sans-serif;padding:40px}}
.os-print{display:none}
@media (max-width:700px){.os-wm-note{display:none}}`;
  // Business names come from the map; "<" is escaped so no name can end the script early.
  const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
  const js = `(function(){var HOST=${json(String(host).toLowerCase())},NOTE=${json(notice)},A=${json(a)};
var h=(location.hostname||'').toLowerCase();
if(!(h&&(HOST.split(' ').indexOf(h)>=0||h==='localhost'||h==='127.0.0.1'))){document.documentElement.innerHTML='<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#111;color:#eee;font:18px/1.5 Arial,sans-serif;padding:24px;text-align:center"><div><h1 style="font-size:26px">'+A.name+'</h1><p>'+NOTE.replace(/</g,'&lt;')+'</p><p>'+A.email+'</p></div></body>';return}
document.body.classList.add('os-guarded');
function mark(){if(!document.querySelector('.os-wm')){var w=document.createElement('div');w.className='os-wm';w.setAttribute('aria-hidden','true');document.body.appendChild(w)}
if(!document.querySelector('.os-wm-note')){var n=document.createElement('div');n.className='os-wm-note';n.textContent=A.name+' · '+A.email+' · concept';document.body.appendChild(n)}}
mark();new MutationObserver(mark).observe(document.body,{childList:true});
setInterval(function(){var w=document.querySelector('.os-wm');if(!w||getComputedStyle(w).display==='none'||+getComputedStyle(w).opacity<.1){if(w)w.remove();mark()}},1500);
var form=function(t){return t&&t.closest&&t.closest('input,textarea,select,[contenteditable]')};
document.addEventListener('contextmenu',function(e){if(!form(e.target))e.preventDefault()});
document.addEventListener('dragstart',function(e){if(e.target&&(e.target.tagName==='IMG'||e.target.tagName==='VIDEO'))e.preventDefault()});
document.addEventListener('copy',function(e){if(!form(e.target)){e.preventDefault();if(e.clipboardData)e.clipboardData.setData('text/plain',NOTE)}});
document.addEventListener('keydown',function(e){var k=(e.key||'').toLowerCase();if((e.ctrlKey||e.metaKey)&&(k==='s'||k==='u'||k==='p'||(k==='c'&&!form(e.target)))){e.preventDefault()}});})();`;
  return `<!-- ${esc(notice)} -->
<style>${css}</style>
<div class="os-wm" aria-hidden="true"></div><div class="os-wm-note" aria-hidden="true">${esc(a.name)} · ${esc(a.email)} · concept</div>
<div class="os-print">${esc(notice)}</div>
<script>${js}</script>`;
}
