// Checks what a business really has online, and says what it seems to need, with the evidence.
// One polite visit to the home page (two tries if it fails); nothing is submitted or stored from the page.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const FREE_MAIL = /^(gmail|googlemail|inbox|yahoo|hotmail|outlook|live|icloud|mail|e-?pasts|apollo|one|tvnet|delfi|yandex|ya|bk|list|proton|protonmail|gmx|aol|me|msn)\./i;
const SOCIAL = /(^|\.)(facebook|fb|instagram|tiktok|wolt|bolt|tripadvisor|linktr|t)\.(com|me|ee)$/i;
const NEEDS_BOOKING = new Set(['restaurant', 'cafe', 'bar', 'pub', 'hairdresser', 'beauty', 'dentist']);

export const NEEDS = ['No website found', 'Only a social page', 'Website does not open', 'Website needs work', 'No online booking found'];

export function isPrivateAddress(ip) {
  const v = ip.toLowerCase().replace(/^::ffff:/, '');
  if (isIP(v) === 4) {
    const [a, b] = v.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19));
  }
  return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
}

/** The readable text of a business's own public page (one visit), or null. */
export async function readPage(url) {
  const u = cleanUrl(url);
  if (!u || isSocial(u)) return null;
  const p = await get(u);
  if (p.status >= 400) return null;
  const text = p.html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<nav[\s\S]*?<\/nav>/gi, ' ').replace(/<br\s*\/?>|<\/(p|li|h\d|tr|div)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return text.length > 80 ? { url: p.url, text: text.slice(0, 6000) } : null;
}

/** GET a public web page, following at most 4 redirects and never reaching private addresses. */
async function get(url) {
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || (u.port && !['80', '443'].includes(u.port))) throw new Error('not a normal web address');
    const ips = await lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true });
    if (!ips.length || ips.some((i) => isPrivateAddress(i.address))) throw new Error('not a public address');
    const t0 = performance.now();
    const res = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OpenSignAI-SiteCheck/0.1; student project)', Accept: 'text/html' }, signal: AbortSignal.timeout(12000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = new URL(res.headers.get('location'), u).href;
      continue;
    }
    const ms = Math.round(performance.now() - t0);
    let html = '';
    const dec = new TextDecoder();
    for await (const chunk of res.body ?? []) {
      html += dec.decode(chunk, { stream: true });
      if (html.length > 1_500_000) break;
    }
    return { status: res.status, url: u.href, html, ms };
  }
  throw new Error('too many redirects');
}

export function cleanUrl(raw) {
  const first = String(raw || '').split(/[;\s]/)[0].trim();
  if (!first) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(first) ? first : `https://${first}`);
    return u.hostname.includes('.') ? u.href : null;
  } catch {
    return null;
  }
}

export const isSocial = (url) => { try { return SOCIAL.test(new URL(url).hostname.replace(/^www\./, '')); } catch { return false; } };

/** A custom email domain (info@shop.lv) often is the website. */
export function domainFromEmail(email) {
  const d = /@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(String(email || '').split(/[;,\s]/)[0].trim())?.[1]?.toLowerCase();
  return d && !FREE_MAIL.test(d) ? d : null;
}

const looksReal = (p) => p.status < 400 && p.html.length > 1500 && !/(domain (is )?for sale|buy this domain|parked|under construction|index of \/|default web page|it works!)/i.test(p.html.slice(0, 4000));

async function open(url) {
  const tries = [url, url.startsWith('https:') ? url.replace('https:', 'http:') : url];
  let last;
  for (const u of tries) {
    try {
      const p = await get(u);
      if (p.status < 500) return p;
      last = new Error(`HTTP ${p.status}`);
    } catch (err) {
      last = err;
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw last;
}

const plain = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Addresses the business might use, made from its name. */
export function guessDomains(name) {
  const own = /\b([a-z0-9-]+\.(?:lv|com|eu|net))\b/i.exec(name || '')?.[1];
  if (own) return [own.toLowerCase()];
  const words = plain(name).replace(/&/g, ' and ').replace(/[^a-z0-9 -]/g, '').split(/[\s-]+/).filter(Boolean);
  const joined = words.join('');
  if (joined.length < 4 || joined.length > 30) return [];
  const list = [`${joined}.lv`, `${joined}.com`];
  if (words.length > 1) list.push(`${words.join('-')}.lv`);
  if (!/riga$/.test(joined)) list.push(`${joined}riga.lv`);
  return list;
}

/** Does this page belong to this business? Its phone number, or its name together with its street. */
export function pageMatches(html, b) {
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const tel = digits(String(b.phone || '').split(/[;,]/)[0]).slice(-8);
  if (tel.length === 8 && digits(html.replace(/<[^>]+>/g, ' ').replace(/[\s().-]+/g, '')).includes(tel)) return true;
  if (tel.length === 8 && html.replace(/[\s().-]+/g, '').includes(tel)) return true;
  const text = plain(html);
  const street = plain(String(b.address || '').split(/\d/)[0]).replace(/\b(iela|gatve|prospekts|bulvaris)\b.*/, '').trim();
  return plain(b.name).length > 3 && text.includes(plain(b.name)) && street.length > 3 && text.includes(street);
}

/** Judge a page we could open. Returns { need, score, evidence } or null when nothing needs work. */
export function judge(page, category) {
  if (page.status === 404 || page.status === 410) return { need: 'Website does not open', score: 'High', evidence: `The listed page answers HTTP ${page.status}.` };
  if (page.status >= 400) return null; // it exists but refuses our visit: we can't judge it
  const h = page.html;
  if (h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, ' ').replace(/\s+/g, ' ').trim().length < 200 && /<script/i.test(h)) return null; // drawn by scripts: our check can't see it
  const faults = [];
  if (!page.url.startsWith('https:')) faults.push('it is not secure (no https)');
  if (!/<meta\b[^>]*\bname=["']?viewport\b/i.test(h)) faults.push('it is not set up for phones');
  if (!/<title[^>]*>\s*\S/i.test(h)) faults.push('it has no page title');
  if (page.ms > 4000) faults.push(`it took ${(page.ms / 1000).toFixed(1)} s to answer`);
  const year = Math.max(0, ...[...h.matchAll(/(?:©|&copy;|copyright)[^0-9<]{0,20}(?:\d{4}\s*[-–]\s*)?(20\d\d)/gi)].map((m) => Number(m[1])));
  if (year && year < new Date().getFullYear() - 4) faults.push(`its copyright year is ${year}`);
  if (faults.some((f) => /https|phones/.test(f)) || faults.length >= 2) return { need: 'Website needs work', score: faults.length >= 2 ? 'High' : 'Medium', evidence: `On its home page: ${faults.join('; ')}.` };
  const booking = /book(ing)?\b|reserv|rezerv|pierakst|pieteik|galdiņ|брон|запис|tableonline|opentable|fresha|booksy|calendly|treatwell|resdiary|dinnerbooking/i.test(h);
  if (NEEDS_BOOKING.has(category) && !booking) return { need: 'No online booking found', score: 'Medium', evidence: 'No booking or reservation words, form or service found on its home page.' };
  return null;
}

/**
 * @param {{category:string, website?:string, email?:string, instagram?:string, facebook?:string}} b
 * @returns {Promise<{need:string|null, score:string|null, evidence:string, website:string|null}>}
 */
export async function assess(b) {
  let url = cleanUrl(b.website);
  if (url && isSocial(url)) return { need: 'Only a social page', score: 'High', evidence: `Its listed website is ${new URL(url).hostname}.`, website: null };
  let from = 'OpenStreetMap';
  if (!url) {
    const domain = domainFromEmail(b.email);
    if (domain) {
      for (const u of [`https://${domain}/`, `https://www.${domain}/`]) {
        try {
          const p = await get(u);
          if (looksReal(p) && !isSocial(p.url)) { url = p.url; from = 'its email domain'; break; }
        } catch { /* no site there */ }
      }
    }
    if (!url) {
      for (const d of guessDomains(b.name || '')) {
        try {
          const p = await get(`https://${d}/`);
          if (looksReal(p) && !isSocial(p.url) && (plain(b.name).includes(d) || pageMatches(p.html, b))) { url = p.url; from = 'a likely address'; break; }
        } catch { /* nothing there */ }
      }
    }
    if (!url) {
      const social = b.instagram || b.facebook;
      return social
        ? { need: 'No website found', score: 'Medium', evidence: `It lists a social page but no website on OpenStreetMap${domain ? `, none opens at ${domain}` : ''}, and none matched at likely addresses.`, website: null }
        : { need: 'No website found', score: 'Medium', evidence: `None listed on OpenStreetMap${domain ? `, none opens at ${domain}` : ''}, and none matched at likely addresses.`, website: null };
    }
  }
  try {
    let page = await open(url);
    // An old http link is not a fault if the secure version works.
    if (page.url.startsWith('http:')) {
      const secure = await get(page.url.replace('http:', 'https:')).catch(() => null);
      if (secure && secure.status < 400 && secure.url.startsWith('https:')) page = secure;
    }
    const verdict = judge(page, b.category);
    return verdict ? { ...verdict, website: url } : { need: null, score: null, evidence: `Website found through ${from}; no clear need seen.`, website: url };
  } catch (err) {
    if (/ENOTFOUND|ENODATA/.test(err.code || err.cause?.code || '')) return { need: 'Website does not open', score: 'High', evidence: 'The address it lists does not exist any more.', website: url };
    if (/CERT|TLS|SSL|certificate/i.test(`${err.cause?.code || ''} ${err.cause?.message || ''}`)) return { need: 'Website needs work', score: 'Medium', evidence: 'Its security certificate is not valid.', website: url };
    return { need: 'Website does not open', score: 'Medium', evidence: 'It did not open in two tries; check it yourself, it may only be blocking our check.', website: url };
  }
}

/** Run fn over a list, a few at a time, until it says stop. */
export async function pool(list, size, fn) {
  let i = 0;
  let stop = false;
  await Promise.all(Array.from({ length: size }, async () => {
    while (!stop && i < list.length) if ((await fn(list[i++])) === 'stop') stop = true;
  }));
}
