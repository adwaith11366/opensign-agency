// The cinematic website (templates/cinematic, from the master prompt): one page per business,
// drawn from a spec { business, brand, copy, menu, reviews, photos, ... }. The animations, styles,
// booking form and chatbot are shared files served at /tpl/cinematic/.

import { fontsUrl } from './brand.js';
import { agencyHost, demoGuard } from './watermark.js';
import { auditPhotos } from '../photos/audit.js';
import { motionFor } from './motion.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '');
const videoCredit = (v) => (v?.by && !v.own ? ` · Video: ${esc(v.by)} on <a href="https://www.pexels.com" target="_blank" rel="noopener">Pexels</a>` : '');
const url = (s) => (/^(https:\/\/\S+|\/media\/\d+)$/.test(String(s || '')) ? String(s) : '');
export const TPL = '/tpl/cinematic';
export const DEFAULT_ORDER = ['marquee', 'story', 'process', 'signatures', 'menu', 'trail', 'reviews', 'reserve', 'social'];
export const SECTION_NAMES = { marquee: 'Moving words', story: 'Story', process: 'Four steps', signatures: 'Signatures', menu: 'Menu or services', trail: 'Photo trail', reviews: 'Reviews', reserve: 'Booking', social: 'Social and photos' };

/** A layout of its own for each business: the order of the middle sections, and which are left out. */
export function makeLayout(r) {
  // A few orders that read well; the story stays near the top, the menu before the booking.
  const orders = [
    ['story', 'process', 'signatures', 'menu', 'trail'], ['story', 'signatures', 'menu', 'process', 'trail'], ['signatures', 'story', 'menu', 'trail', 'process'],
    ['story', 'menu', 'signatures', 'trail', 'process'], ['story', 'trail', 'signatures', 'menu', 'process'], ['signatures', 'menu', 'story', 'process', 'trail'],
  ];
  const mid = orders[Math.floor(r() * orders.length)];
  const hidden = [];
  if (r() < 0.35) hidden.push('trail');
  if (r() < 0.25) hidden.push('process');
  if (r() < 0.2) hidden.push('marquee');
  return { order: ['marquee', ...mid, 'reviews', 'reserve', 'social'], hidden };
}

/** A section the client asked for: text, a list, questions and answers, or photos. */
function customSection(s, photo) {
  const head = `<div class="section__head"><p class="eyebrow">${esc(s.eyebrow || '')}</p><h2 class="display reveal-words">${esc(s.title)}</h2></div>`;
  const items = (s.items || []).filter((i) => i && (i.title || i.text));
  const inner = s.kind === 'faq'
    ? `<div class="custom-faq">${items.map((i) => `<details><summary>${esc(i.title)}</summary><p>${esc(i.text)}</p></details>`).join('')}</div>`
    : s.kind === 'gallery'
      ? `<div class="social__grid">${(s.photos || []).slice(0, 6).map((src) => `<a data-tilt>${photo(src, s.title, 700)}</a>`).join('')}</div>`
      : s.kind === 'list'
        ? `<div class="custom-list">${items.map((i, k) => `<div class="reveal-up"><span class="accordion__num">0${k + 1}</span><h3>${esc(i.title)}</h3><p>${esc(i.text || '')}</p></div>`).join('')}</div>`
        : '';
  return `<section class="section custom" id="${esc(s.id)}">${head}${s.text ? `<p class="lead reveal-up">${esc(s.text)}</p>` : ''}${inner}</section>`;
}

// What the page calls things, by kind of business.
export function profileFor(category) {
  const food = ['cafe', 'restaurant', 'bar', 'pub', 'fast_food', 'bakery', 'pastry'];
  const appointment = ['hairdresser', 'beauty', 'massage', 'tattoo', 'dentist', 'optician', 'veterinary', 'car_repair', 'fitness'];
  if (food.includes(category)) return { takesBookings: !['fast_food', 'bakery', 'pastry'].includes(category), guests: true, labels: { book: 'Book a table', booking: 'a table', menu: 'menu', menuTitle: 'Menu', reserve: 'Reservations', visit: 'Come by' } };
  if (appointment.includes(category)) return { takesBookings: true, guests: false, labels: { book: 'Book a visit', booking: 'a visit', menu: 'services', menuTitle: 'Services', reserve: 'Appointments', visit: 'Find us' } };
  return { takesBookings: false, guests: false, labels: { book: 'Contact us', booking: 'a visit', menu: 'range', menuTitle: 'What we offer', reserve: 'Visit', visit: 'Visit the shop' } };
}

// A line drawing for the story section, by kind of business.
const DRAWINGS = {
  cup: '<path d="M90 170 h200 v40 c0 70 -45 120 -100 120 s-100 -50 -100 -120 z"/><path d="M290 190 c40 0 50 50 10 70 l-15 6"/><path d="M60 345 h260"/><path d="M150 145 c-20 -25 20 -40 0 -70 s20 -40 0 -60"/><path d="M195 145 c-20 -25 20 -40 0 -70 s20 -40 0 -60"/><path d="M240 145 c-20 -25 20 -40 0 -70 s20 -40 0 -60"/>',
  bread: '<path d="M70 250 c0 -80 60 -120 130 -120 s130 40 130 120 v40 h-260 z"/><path d="M130 160 l30 40 M190 140 l30 45 M250 150 l25 45"/><path d="M50 330 h300"/>',
  plate: '<circle cx="200" cy="220" r="110"/><circle cx="200" cy="220" r="70"/><path d="M50 120 v80 c0 15 10 25 20 25 v130 M40 120 v60 M60 120 v60"/><path d="M350 120 c-25 20 -25 80 0 100 v135"/>',
  glass: '<path d="M120 90 h160 l-80 110 z"/><path d="M200 200 v120 M140 330 h120"/><circle cx="235" cy="120" r="12"/><path d="M260 60 l-40 60"/>',
  bloom: '<circle cx="200" cy="150" r="30"/><path d="M200 120 c-20 -60 40 -60 0 0 M230 150 c60 -20 60 40 0 0 M200 180 c20 60 -40 60 0 0 M170 150 c-60 20 -60 -40 0 0"/><path d="M200 180 c0 60 -10 120 -10 170 M195 260 c30 -10 50 -30 60 -60"/>',
  tool: '<path d="M120 300 l120 -120"/><path d="M240 180 c-20 -40 10 -90 60 -80 l-30 30 10 30 30 10 30 -30 c10 50 -40 80 -80 60"/><path d="M110 290 l20 20 -40 40 -20 -20 z"/>',
  spark: '<path d="M200 60 l25 90 90 25 -90 25 -25 90 -25 -90 -90 -25 90 -25 z"/><circle cx="310" cy="290" r="20"/><circle cx="90" cy="300" r="12"/>',
};
const DRAWING_OF = { cafe: 'cup', bakery: 'bread', pastry: 'bread', restaurant: 'plate', fast_food: 'plate', bar: 'glass', pub: 'glass', florist: 'bloom', gift: 'bloom', car_repair: 'tool', bicycle: 'tool', furniture: 'tool', tailor: 'tool' };

/** Opening hours as the template wants them: 0..6 -> { open, close } or null. */
export function templateHours(week) {
  if (!week) return null;
  return Object.fromEntries(week.map((ranges, d) => {
    if (!ranges?.length) return [d, null];
    const open = ranges[0][0];
    let close = ranges[ranges.length - 1][1];
    if (close === '00:00' || close === '24:00') close = '23:59';
    return [d, { open, close }];
  }));
}

function hoursLines(hours) {
  if (!hours) return '';
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const rows = [];
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const h = hours[d];
    const text = h ? `${h.open} – ${h.close}` : 'Closed';
    const last = rows[rows.length - 1];
    if (last && last.text === text) last.to = names[d];
    else rows.push({ from: names[d], to: null, text });
  }
  return rows.map((r) => `${r.from}${r.to ? `–${r.to}` : ''} ${esc(r.text)}`).join('<br>');
}

const img = (src, w) => (!src ? '' : /^https:\/\/images\.unsplash\.com\//.test(src) ? `${src}${src.includes('?') ? '&' : '?'}w=${w}&q=80&auto=format` : src);

/** The whole page. */
export function renderCinematic(spec) {
  // Every labelled picture is checked against its label before the page is drawn (see photos/audit.js).
  spec = auditPhotos(spec).spec;
  // Its own motion style (how things appear, the title, photos, buttons, tempo): see motion.js.
  const motion = motionFor(spec);
  const { business: b, brand, copy: c, photos: p } = spec;
  const prof = { ...profileFor(b.category), ...(spec.profile || {}) };
  const L = { ...prof.labels, ...(spec.labels || {}) };
  // Without known opening hours there are no times to offer, so no booking form.
  const book = prof.takesBookings && Boolean(b.hours);
  const colors = brand.colors;
  const vars = `--bg:${colors.bg};--bg-2:${colors.bg2};--ink:${colors.ink};--muted:${colors.muted};--accent:${colors.accent};--accent-2:${colors.accent2};--on-accent:${colors.onAccent};--soft:${colors.soft};--field:${colors.field};--font-display:"${brand.fonts.display}",Georgia,serif;--font-body:"${brand.fonts.body}",system-ui,sans-serif;--radius:${brand.radius}px;--grade:${brand.grade || 'none'};`;
  const site = {
    name: b.name,
    slug: spec.slug,
    demo: Boolean(spec.demo),
    address: b.address || '',
    mapsUrl: b.mapsUrl,
    phone: b.phone || '',
    email: b.email || '',
    hours: b.hours || { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null },
    reservations: book ? { maxGuests: spec.bookingRules?.maxGuests || (prof.guests ? 10 : 1), slotMinutes: prof.guests ? 30 : 60, lastBookingBeforeClose: 60 } : null,
    takesBookings: book,
    bookingUrl: spec.demo ? null : `/api/public/booking/${spec.slug}`,
    orderUrl: b.orderUrl || null,
    socials: b.socials || [],
    handle: b.handle || '',
    currency: '€',
    labels: L,
    facts: spec.facts || {},
    menu: spec.menu || [],
  };
  const fx = {
    hero: { shot1: { src: img(p.hero.shot1.src, 2400), focus: p.hero.shot1.focus || [0.5, 0.5], steam: p.hero.shot1.steam || p.hero.shot1.focus || [0.5, 0.45] }, shot2: p.hero.shot2 ? { src: img(p.hero.shot2.src, 2400), focus: p.hero.shot2.focus || [0.5, 0.5] } : null },
    trail: (p.trail || []).map((s) => img(s, 600)),
    particles: brand.particles,
    light: brand.light,
    grade: brand.grade || null,
    // The video plays instead of the photo scene; the photo (or the video's first frame) shows while it loads.
    video: spec.video?.src ? { src: spec.video.src, srcMobile: spec.video.mobile || null, focus: spec.video.focus || [0.5, 0.5], push: 0.12 } : null,
  };
  const sections = [];
  const shown = (k) => (spec.layout?.order || DEFAULT_ORDER).includes(k) && !(spec.layout?.hidden || []).includes(k);
  const nav = [];
  if (shown('story')) nav.push(['story', 'Story']);
  if (shown('menu')) nav.push(['menu', L.menuTitle]);
  for (const s of spec.layout?.custom || []) if (s.nav) nav.push([s.id, s.nav[0].toUpperCase() + s.nav.slice(1)]);
  if (book && shown('reserve')) nav.push(['reserve', L.reserve]);
  if (spec.reviews?.length && shown('reviews')) nav.push(['reviews', 'Reviews']);
  if (spec.ordering) nav.push(['order', 'Order']);
  nav.push(['visit', 'Visit']);

  // Library photos come in three sizes, so phones load small ones and large or sharp screens get crisp ones.
  const photo = (src, alt, w = 1400) => (!url(src) ? '' : src.startsWith('https://images.unsplash.com/')
    ? `<img src="${esc(img(src, w))}" srcset="${[700, 1200, 1800, 2600].map((x) => `${esc(img(src, x))} ${x}w`).join(', ')}" sizes="(max-width: 800px) 100vw, ${Math.round(w / 24)}vw" alt="${esc(alt || '')}" loading="lazy" decoding="async">`
    : `<img src="${esc(img(src, w))}" alt="${esc(alt || '')}" loading="lazy" decoding="async">`);
  const credits = [...new Set((spec.credits || []).map((x) => x.by).filter(Boolean))];
  const drawing = DRAWINGS[DRAWING_OF[b.category] || 'spark'];

  // The middle of the page, one block per section; the layout decides which appear and in what order.
  const blocks = {
    marquee: `<section class="marquee" aria-hidden="true">
    <div class="marquee__track" data-marquee="1">${[...c.marquee1, ...c.marquee1].map((w) => `<span>${esc(w)}</span><span>✦</span>`).join('')}</div>
    <div class="marquee__track marquee__track--outline" data-marquee="-1">${[...c.marquee2, ...c.marquee2].map((w) => `<span>${esc(w)}</span><span>✦</span>`).join('')}</div>
  </section>`,
    story: `<section class="story section" id="story">
    <div class="story__text">
      <p class="eyebrow">${esc(c.storyEyebrow || 'About')}</p>
      <h2 class="display reveal-words">${esc(c.storyHead)}</h2>
      <p class="lead reveal-up">${esc(c.storyLead)}</p>
      <p class="typewriter" data-typewriter="${esc((c.typewriter || []).join('|'))}"></p>
    </div>
    <div class="story__art">
      <figure class="photo-reveal" data-parallax="0.12">${photo(p.story, c.storyHead)}</figure>
      <svg class="draw-svg draw-svg--overlay" viewBox="0 0 400 400" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>
    </div>
  </section>`,
    process: `<section class="process" id="process">
    <div class="process__sticky">
      <div class="process__intro">
        <p class="eyebrow">${esc(c.processEyebrow)}</p>
        <h2 class="display">${esc(c.processHead)}</h2>
        <div class="process__bar"><span id="processBar"></span></div>
      </div>
      <div class="process__track" id="processTrack">
        ${c.process.slice(0, 4).map((s, i) => `<article class="process__card" data-tilt>${photo(p.process[i], s.title, 1000)}<div class="process__text"><span>0${i + 1}</span><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></div></article>`).join('\n        ')}
      </div>
    </div>
  </section>`,
    signatures: `<section class="menu section" id="signatures">
    <div class="section__head">
      <p class="eyebrow">${esc(c.signaturesEyebrow || 'Signatures')}</p>
      <h2 class="display reveal-words">${esc(c.signaturesHead)}</h2>
    </div>
    <div class="accordion">
      ${c.signatures.slice(0, 4).map((s, i) => `<article class="accordion__panel${i ? '' : ' is-active'}" style="--hue: ${[28, 12, 40, 350][i]}; --img: url('${esc(img(p.signatures[i], 2000))}')"><div class="accordion__body"><span class="accordion__num">0${i + 1}</span><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p>${s.price ? `<span class="accordion__price">${esc(s.price)}</span>` : ''}</div></article>`).join('\n      ')}
    </div>
  </section>`,
    menu: `<section class="fullmenu section" id="menu">
    <div class="section__head">
      <p class="eyebrow">${esc(L.menuTitle)}</p>
      <h2 class="display reveal-words">${esc(c.menuHead)}</h2>
    </div>
    ${spec.menuSample ? `<p class="sample-note">Sample ${esc(L.menu)}: examples of what a ${esc(String(b.category || 'business').replace(/_/g, ' '))} like this offers, to be replaced with the real one.</p>` : ''}
    <div class="tabs" role="tablist" id="menuTabs"></div>
    <div class="fullmenu__list" id="menuList"></div>
    ${c.menuNote || prof.guests ? `<p class="fullmenu__note">${esc(c.menuNote || 'V vegetarian · VG vegan · GF gluten free')}</p>` : ''}
  </section>`,
    trail: `<section class="trail section" id="trail">
    <div class="trail__inner">
      <p class="eyebrow">${esc(c.trailEyebrow || 'A closer look')}</p>
      <h2 class="display">${esc(c.trailHead || 'Move your cursor around here.')}</h2>
    </div>
  </section>`,
    reviews: spec.reviews?.length ? `<section class="reviews section" id="reviews">
    <div class="section__head"><p class="eyebrow">Reviews</p><h2 class="display reveal-words">What people say.</h2></div>
    <div class="flip-grid">${spec.reviews.slice(0, 3).map((r) => `<div class="flip" tabindex="0"><div class="flip__inner"><div class="flip__face flip__front"><span class="flip__stars">${'★'.repeat(Math.max(1, Math.min(5, Number(r.rating) || 5)))}</span><h3>"${esc(r.headline || String(r.quote).split(/(?<=[.!?])\s/)[0].slice(0, 70))}"</h3><span class="flip__hint">Hover or tap</span></div><div class="flip__face flip__back"><p>${esc(r.quote)}</p><span>— ${esc(r.author)}, ${esc(r.platform || 'Google')}</span></div></div></div>`).join('')}</div>
  </section>` : '',
    reserve: book ? `<section class="reserve section" id="reserve">
    <div class="reserve__grid">
      <div class="reserve__side">
        <p class="eyebrow">${esc(L.reserve)}</p>
        <h2 class="display reveal-words">${esc(c.reserveHead)}</h2>
        <p class="lead reveal-up">${esc(c.reserveLead)}</p>
        <figure class="photo-reveal reserve__photo" data-parallax="0.08">${photo(p.reserve, c.reserveHead, 1000)}</figure>
        <div class="reserve__bookings" id="myBookings" hidden><h4>Your bookings</h4><ul id="myBookingsList"></ul></div>
      </div>
      <form class="reserve__card" id="reserveForm" novalidate>
        <div class="reserve__fields">
          <div class="field-row">
            <label class="field"><span>Date</span><input type="date" name="date" required></label>
            <label class="field"><span>Time</span><select name="time" required><option value="">Pick a date first</option></select></label>
          </div>
          ${prof.guests ? `<div class="field"><span>Guests</span><div class="stepper"><button type="button" data-step="-1" aria-label="Fewer guests">−</button><input type="number" name="guests" value="2" min="1" max="10" readonly><button type="button" data-step="1" aria-label="More guests">+</button></div></div>` : '<input type="hidden" name="guests" value="1">'}
          <label class="field"><span>Name</span><input type="text" name="name" autocomplete="name" required></label>
          <div class="field-row">
            <label class="field"><span>Email</span><input type="email" name="email" autocomplete="email" required></label>
            <label class="field"><span>Phone</span><input type="tel" name="phone" autocomplete="tel" required></label>
          </div>
          <label class="field"><span>Notes (optional)</span><textarea name="notes" rows="2"></textarea></label>
          <p class="form-error" id="formError" role="alert"></p>
          <button class="btn btn--block" type="submit"><span class="btn__label">${esc(spec.demo ? 'Try a demo booking' : 'Request booking')}</span></button>
        </div>
        <div class="reserve__done" id="reserveDone" hidden>
          <div class="check"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div>
          <h3 id="reserveTitle">${esc(spec.demo ? 'Demo booking made.' : 'Request sent.')}</h3>
          <p id="reserveSummary"></p>
          <button type="button" class="btn btn--ghost" id="reserveAgain">Make another booking</button>
        </div>
      </form>
    </div>
  </section>` : '',
    social: `<section class="social section" id="social">
    <div class="social__head">
      <div><p class="eyebrow">${esc(site.socials.length ? 'Follow along' : 'Around here')}</p><h2 class="display">${esc(b.handle || c.socialHead || b.name)}</h2></div>
      <div class="social__links" data-socials="large"></div>
    </div>
    <div class="social__grid">
      ${(p.social || []).slice(0, 6).map((s) => `<a href="${esc(site.socials.find((x) => x.id === 'instagram')?.url || '#visit')}" ${site.socials.length ? 'target="_blank" rel="noopener"' : ''} data-tilt data-cursor="View">${photo(s, b.name, 700)}</a>`).join('\n      ')}
    </div>
  </section>`,
  };
  for (const s of spec.layout?.custom || []) blocks[s.id] = customSection(s, photo);
  const order = (spec.layout?.order || DEFAULT_ORDER).filter((k) => blocks[k] && !(spec.layout?.hidden || []).includes(k));
  return `<!DOCTYPE html>
<html lang="${esc(spec.lang || 'en')}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  ${spec.demo ? '<meta name="robots" content="noindex, nofollow">\n  ' : ''}<title>${esc(b.name)}${c.titleTail ? ` · ${esc(c.titleTail)}` : ''}</title>
  <meta name="description" content="${esc(c.heroSub || '')}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="${esc(fontsUrl(brand))}" rel="stylesheet" media="print" onload="this.media='all'">
  ${spec.video?.src ? `<link rel="preload" as="video" href="${esc(spec.video.src)}" type="video/mp4">\n  ` : ''}<link rel="stylesheet" href="${TPL}/css/style.css">
  <link rel="stylesheet" href="${TPL}/css/sections.css">
  <style>:root{${vars}}</style>
</head>
<body data-reveal="${motion.reveal}" data-title="${motion.title}" data-photo="${motion.photo}" data-hover="${motion.hover}" data-tempo="${motion.tempo}">
  ${spec.demo ? `<div class="concept" role="note"><span class="concept__long">Concept site prepared for ${esc(b.name)} by OpenSign AI, not affiliated. ${prof.takesBookings ? 'Bookings here are not sent.' : ''}</span><span class="concept__short">Concept by OpenSign AI · not affiliated</span></div>` : ''}
  <div class="loader" id="loader"><div class="loader__brand">${b.logo ? `<img src="${esc(b.logo)}" alt="${esc(b.name)}">` : esc(b.shortName || b.name)}</div><div class="loader__count" id="loaderCount">0</div><div class="loader__line"><span id="loaderLine"></span></div></div>
  <div class="cursor" aria-hidden="true"><div class="cursor__dot"></div><div class="cursor__ring"><span class="cursor__label"></span></div></div>

  <header class="nav" id="nav">
    <a href="#top" class="nav__logo${b.logo ? ' nav__logo--img' : ''}">${b.logo ? `<img src="${esc(b.logo)}" alt="${esc(b.name)}">` : esc(b.shortName || b.name)}</a>
    <nav class="nav__links">${nav.map(([id, label]) => `<a href="${id === 'order' ? 'menu.html' : `#${id}`}">${esc(label)}</a>`).join('')}</nav>
    <a href="${book ? '#reserve' : '#visit'}" class="btn btn--small">${esc(book ? L.book : 'Visit')}</a>
  </header>

  <section class="hero" id="top">
    <div class="hero__sticky">
      <canvas class="hero__canvas" id="heroCanvas"></canvas>
      <div class="hero__shade"></div>
      <div class="hero__content">
        <p class="eyebrow" data-hero-fade="in-out">${esc(c.eyebrow)}</p>
        <h1 class="hero__title${motion.title === 'glitch' ? ' glitch' : ''}" data-text="${esc(c.heroTitle)}">${esc(c.heroTitle)}</h1>
        <p class="hero__sub" data-hero-fade="in-out">${esc(c.heroSub)}</p>
      </div>
      <div class="hero__late" data-hero-fade="late">
        <h2 class="display">${esc(c.heroLate)}</h2>
        <a href="#menu" class="btn">${esc(c.heroButton || `See the ${L.menu}`)}</a>
      </div>
      <div class="scroll-hint" data-hero-fade="out">Scroll</div>
      <div class="hero__progress"><span id="heroProgress"></span></div>
    </div>
  </section>

  ${order.map((k) => blocks[k]).join('\n\n  ')}

  <section class="visit section" id="visit">
    <div class="visit__bg" data-parallax="0.15" style="--img: url('${esc(img(p.visit, 1400))}')"></div>
    <div class="visit__grid">
      <div>
        <p class="eyebrow">Visit</p>
        <h2 class="display reveal-words">${esc(c.visitHead || L.visit)}</h2>
        <a href="${esc(b.mapsUrl)}" target="_blank" rel="noopener" class="btn magnetic">Get directions</a>
        ${book ? `<a href="#reserve" class="btn btn--ghost">${esc(L.book)}</a>` : b.phone ? `<a href="tel:${esc(String(b.phone).replace(/[^+\d]/g, ''))}" class="btn btn--ghost">Call</a>` : ''}
      </div>
      <div class="visit__info reveal-up">
        ${b.noAddress ? '' : `<h4>Address</h4>
        <p>${esc(b.address || 'Rīga')}</p>`}
        ${b.hours ? `<h4>Hours</h4><p>${hoursLines(b.hours)}</p>` : ''}
        ${b.phone ? `<h4>Phone</h4><p><a href="tel:${esc(String(b.phone).replace(/[^+\d]/g, ''))}">${esc(b.phone)}</a></p>` : ''}
      </div>
    </div>
    <footer class="footer">
      <span>© ${esc(b.name)}</span>
      <div class="footer__socials" data-socials="small"></div>
      <span class="photo-credit">${credits.length ? `Photos: ${credits.slice(0, 6).map(esc).join(', ')}${credits.length > 6 ? ' and others' : ''} on <a href="https://unsplash.com" target="_blank" rel="noopener">Unsplash</a>${spec.demo ? ' (example photos)' : ''}` : 'Photos: the business'}${videoCredit(spec.video)}</span>
    </footer>
  </section>

  <script>window.SITE = ${js(site)}; window.SITE_FX = ${js(fx)};</script>
  <script src="${TPL}/js/reservation.js"></script>
  <script src="${TPL}/js/chatbot.js"></script>
  <script src="${TPL}/js/main.js"></script>
  ${spec.demo ? demoGuard({ host: agencyHost(), business: b.name }) : ''}
</body>
</html>`;
}
