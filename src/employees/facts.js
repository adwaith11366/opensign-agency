// What OpenStreetMap says about a business: opening hours and services. Read fresh when a demo is built.

const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const ORDER = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const NAMES = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Closed'],
  lv: ['Svētdiena', 'Pirmdiena', 'Otrdiena', 'Trešdiena', 'Ceturtdiena', 'Piektdiena', 'Sestdiena', 'Slēgts'],
  ru: ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Закрыто'],
};

/**
 * Opening hours as 7 lists (index 0 = Sunday, like Date.getDay) of [open, close] times, or null when the text
 * is not one of the plain forms we understand ("Mo-Fr 08:00-20:00; Sa,Su 10:00-18:00; PH off").
 */
export function parseHours(text) {
  const raw = String(text || '').trim().replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/g, (d) => d.slice(0, 2));
  if (!raw) return null;
  const week = Array.from({ length: 7 }, () => []);
  if (raw === '24/7') return week.map(() => [['00:00', '24:00']]);
  const rules = raw.replace(/(\d|off|closed)\s*,\s*(?=(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b)/g, '$1;').split(';').map((r) => r.trim()).filter(Boolean);
  let any = false;
  for (const rule of rules) {
    if (/^(PH|SH)\b/.test(rule)) continue;
    const m = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:\s*-\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))?\s*,?\s*)+)?\s*(off|closed|\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}(?:\s*,\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})*)$/i.exec(rule);
    if (!m) return null;
    const days = new Set();
    if (!m[1]) DAYS.forEach((_, i) => days.add(i));
    else {
      for (const part of m[1].split(',').map((p) => p.trim()).filter((p) => p && p !== 'PH')) {
        const [a, b] = part.split('-').map((p) => ORDER.indexOf(p.trim()));
        for (let i = a, n = 0; n < 7; n++, i = (i + 1) % 7) {
          days.add((i + 1) % 7);
          if (b === undefined || i === b) break;
        }
      }
    }
    const times = /off|closed/i.test(m[2]) ? [] : m[2].split(',').map((t) => t.split('-').map((x) => x.trim().padStart(5, '0')));
    if (times.flat().some((t) => Number(t.slice(0, 2)) > 24 || Number(t.slice(3)) > 59)) return null;
    days.forEach((d) => { week[d] = times; });
    any = true;
  }
  return any ? week : null;
}

/** Opening hours as readable lines, Monday first, or null. */
export function hoursLines(week, lang = 'en') {
  if (!week) return null;
  const n = NAMES[lang] || NAMES.en;
  return [1, 2, 3, 4, 5, 6, 0].map((d) => `${n[d]}: ${week[d].length ? week[d].map(([a, b]) => `${a}-${b}`).join(', ') : n[7]}`);
}

const USEFUL = { cuisine: 'cuisine', takeaway: 'takeaway', delivery: 'delivery', outdoor_seating: 'outdoor seating', wheelchair: 'wheelchair access', internet_access: 'internet', 'diet:vegan': 'vegan food', 'diet:vegetarian': 'vegetarian food', breakfast: 'breakfast', reservation: 'takes reservations', craft: 'craft', beauty: 'beauty services', clothes: 'clothes', 'service:bicycle:repair': 'bicycle repair', male: 'men', female: 'women', description: 'description' };

/** The tags worth showing on a demo, as { label: value }. */
export function usefulTags(tags = {}) {
  const out = {};
  for (const [k, label] of Object.entries(USEFUL)) if (tags[k] && tags[k] !== 'no') out[label] = String(tags[k]).slice(0, 200);
  return out;
}

/** Fresh tags for one business from the OpenStreetMap API (free, no key); null when it can't be reached. */
export async function freshTags(sourceRef) {
  const m = /^osm:(node|way|relation)\/(\d+)$/.exec(sourceRef || '');
  if (!m) return null;
  try {
    const res = await fetch(`https://api.openstreetmap.org/api/0.6/${m[1]}/${m[2]}.json`, { headers: { 'User-Agent': 'OpenSignAI-LeadScout/0.1 (student project)' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    return (await res.json()).elements?.[0]?.tags ?? null;
  } catch {
    return null;
  }
}
