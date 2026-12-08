// The agency's mark on every demo and draft page: a small badge in the bottom-left corner with its name and email,
// a copyright line, and guards that make copying the concept awkward (no right-click, saving, printing or
// selecting, and it refuses to run on any other website). A determined person can still get round guards
// in a browser; the watermark, the notice and the copyright are what stay with a copy.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The addresses where the agency's own pages run (demo pages refuse to run anywhere else). */
export const agencyHost = () => [process.env.PUBLIC_URL, process.env.RENDER_EXTERNAL_URL].map((u) => { try { return new URL(u).hostname; } catch { return null; } }).filter(Boolean).join(' ');

export const AGENCY = () => ({ name: process.env.AGENCY_NAME || 'OpenSign AI', email: process.env.AGENCY_EMAIL || 'openstudio.riga@gmail.com' });

/**
 * HTML for the end of <body> on a demo page. host: the agency's own address (the page refuses to run elsewhere).
 */
export function demoGuard({ host = '', business = '' } = {}) {
  const a = AGENCY();
  const year = new Date().getFullYear();
  const notice = `This concept for ${business || 'this business'} was designed by ${a.name} (${a.email}). Design, text, code and layout © ${year} ${a.name}. It may not be copied, saved or used without a signed agreement.`;
  // One small badge in the corner (it stays when the page scrolls); the concept line, if the page has one, sits above it.
  const css = `.os-wm{position:fixed;left:12px;bottom:12px;z-index:2147483001;pointer-events:none;display:flex;align-items:center;gap:6px;font:600 11px/1.25 Arial,sans-serif;color:#fff;background:rgba(0,0,0,.62);padding:6px 10px;border-radius:999px;max-width:calc(100vw - 110px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 10px rgba(0,0,0,.25);opacity:.92}
.concept{bottom:52px!important}
body.os-guarded{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
body.os-guarded input,body.os-guarded textarea,body.os-guarded select{-webkit-user-select:text;user-select:text}
body.os-guarded img,body.os-guarded video{-webkit-user-drag:none;pointer-events:auto}
@media print{body>*:not(.os-print){display:none!important}.os-print{display:block!important;font:16px/1.5 Arial,sans-serif;padding:40px}}
.os-print{display:none}
@media (max-width:600px){.os-wm{font-size:10px;padding:5px 9px;left:10px;bottom:10px}}`;
  // Business names come from the map; "<" is escaped so no name can end the script early.
  const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
  const js = `(function(){var HOST=${json(String(host).toLowerCase())},NOTE=${json(notice)},A=${json(a)};
var h=(location.hostname||'').toLowerCase();
if(!(h&&(HOST.split(' ').indexOf(h)>=0||h==='localhost'||h==='127.0.0.1'))){document.documentElement.innerHTML='<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#111;color:#eee;font:18px/1.5 Arial,sans-serif;padding:24px;text-align:center"><div><h1 style="font-size:26px">'+A.name+'</h1><p>'+NOTE.replace(/</g,'&lt;')+'</p><p>'+A.email+'</p></div></body>';return}
document.body.classList.add('os-guarded');
function mark(){if(!document.querySelector('.os-wm')){var w=document.createElement('div');w.className='os-wm';w.setAttribute('aria-hidden','true');w.textContent='© '+A.name+' · '+A.email;document.body.appendChild(w)}}
mark();new MutationObserver(mark).observe(document.body,{childList:true});
setInterval(function(){var w=document.querySelector('.os-wm');if(!w||getComputedStyle(w).display==='none'||+getComputedStyle(w).opacity<.1){if(w)w.remove();mark()}},1500);
var form=function(t){return t&&t.closest&&t.closest('input,textarea,select,[contenteditable]')};
document.addEventListener('contextmenu',function(e){if(!form(e.target))e.preventDefault()});
document.addEventListener('dragstart',function(e){if(e.target&&(e.target.tagName==='IMG'||e.target.tagName==='VIDEO'))e.preventDefault()});
document.addEventListener('copy',function(e){if(!form(e.target)){e.preventDefault();if(e.clipboardData)e.clipboardData.setData('text/plain',NOTE)}});
document.addEventListener('keydown',function(e){var k=(e.key||'').toLowerCase();if((e.ctrlKey||e.metaKey)&&(k==='s'||k==='u'||k==='p'||(k==='c'&&!form(e.target)))){e.preventDefault()}});})();`;
  return `<!-- ${esc(notice)} -->
<style>${css}</style>
<div class="os-wm" aria-hidden="true">© ${esc(a.name)} · ${esc(a.email)}</div>
<div class="os-print">${esc(notice)}</div>
<script>${js}</script>`;
}

/** A page made with the older, full-page watermark: its guard is cut out, so the corner badge can go in its place. */
export function withoutOldGuard(html) {
  if (!html.includes('os-wm-note')) return html;
  const from = html.indexOf('<!-- This concept for ');
  const to = from < 0 ? -1 : html.indexOf('</script>', from);
  return to < 0 ? html : html.slice(0, from) + html.slice(to + '</script>'.length);
}
