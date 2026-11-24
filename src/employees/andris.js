// Andris, Lead Scout: finds Riga businesses with no website listed, using OpenStreetMap (free, no key).
// The AI model (when available) reads the task to pick categories, district and count; otherwise keywords do.

import { aiAvailable, arr, generateJson, obj, str } from '../ai/index.js';
import { upsertLead } from '../db/records.js';
import { BlockedError } from '../workflow/errors.js';
import { numberIn } from './common.js';

// Public Overpass (OpenStreetMap query) servers, tried in order until one answers.
const OVERPASS_URLS = process.env.OVERPASS_URL
  ? process.env.OVERPASS_URL.split(',')
  : [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
      'https://overpass.private.coffee/api/interpreter',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    ];

async function queryOverpass(query) {
  const errors = [];
  for (const url of OVERPASS_URLS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': 'OpenSignStudio-LeadScout/0.1',
        },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      errors.push(`${new URL(url).hostname}: ${err.message}`);
    }
  }
  throw new Error(errors.join('; '));
}

// OpenStreetMap tags per category.
export const CATEGORIES = {
  cafe: ['amenity', 'cafe'],
  restaurant: ['amenity', 'restaurant'],
  bar: ['amenity', 'bar'],
  pub: ['amenity', 'pub'],
  fast_food: ['amenity', 'fast_food'],
  bakery: ['shop', 'bakery'],
  pastry: ['shop', 'pastry'],
  hairdresser: ['shop', 'hairdresser'],
  beauty: ['shop', 'beauty'],
  florist: ['shop', 'florist'],
  clothes: ['shop', 'clothes'],
  gift: ['shop', 'gift'],
  dentist: ['amenity', 'dentist'],
};

const KEYWORDS = [
  [/caf[eé]|coffee|kafejn/i, ['cafe']],
  [/restaurant|restorān|dining|eater/i, ['restaurant']],
  [/\bbars?\b|\bpubs?\b/i, ['bar', 'pub']],
  [/fast.?food|kebab|pizza|street food/i, ['fast_food']],
  [/baker|pastr|maizn|konditor/i, ['bakery', 'pastry']],
  [/salon|hair|barber|frizet/i, ['hairdresser', 'beauty']],
  [/beauty|nail|spa\b|cosmet/i, ['beauty']],
  [/flower|florist|zied/i, ['florist']],
  [/cloth|fashion|boutique/i, ['clothes']],
  [/gift|souvenir/i, ['gift']],
  [/dent/i, ['dentist']],
];

// Approximate centres of Riga neighbourhoods; searches use a radius around them.
export const DISTRICTS = {
  'Old Riga': [56.9496, 24.1052],
  Centrs: [56.956, 24.117],
  'Agenskalns': [56.944, 24.075],
  Teika: [56.98, 24.17],
  Purvciems: [56.958, 24.195],
  Imanta: [56.955, 23.99],
  Mezaparks: [57.0, 24.14],
  Kengarags: [56.905, 24.185],
  Plavnieki: [56.938, 24.22],
  Ziepniekkalns: [56.9, 24.1],
  Avoti: [56.95, 24.14],
  Grizinkalns: [56.959, 24.145],
  Sarkandaugava: [56.995, 24.12],
  Tornakalns: [56.935, 24.095],
};
const DISTRICT_WORDS = [
  [/old riga|vecr[iī]ga|old town/i, 'Old Riga'],
  [/centr/i, 'Centrs'],
  [/[aā]genskaln/i, 'Agenskalns'],
  [/teik/i, 'Teika'],
  [/purvciem/i, 'Purvciems'],
  [/imant/i, 'Imanta'],
  [/me[zž]apark/i, 'Mezaparks'],
  [/[kķ]engarag/i, 'Kengarags'],
  [/p[lļ]avniek/i, 'Plavnieki'],
  [/ziepniekkaln/i, 'Ziepniekkalns'],
  [/avot/i, 'Avoti'],
  [/gr[iī]zi[nņ]kaln/i, 'Grizinkalns'],
  [/sarkandaugav/i, 'Sarkandaugava'],
  [/tor[nņ]akaln/i, 'Tornakalns'],
];
const RIGA_BBOX = '56.85,23.93,57.09,24.33';

function planFromKeywords(text) {
  const cats = new Set();
  for (const [re, list] of KEYWORDS) if (re.test(text)) list.forEach((c) => cats.add(c));
  const district = DISTRICT_WORDS.find(([re]) => re.test(text))?.[1] ?? null;
  return {
    categories: cats.size ? [...cats] : ['cafe', 'restaurant', 'bakery', 'hairdresser', 'beauty', 'florist'],
    district,
    count: numberIn(text, 20, 100),
  };
}

async function planFromClaude(text) {
  const plan = await generateJson({
    system: 'You turn a lead-search request into search parameters. Use only the listed values.',
    prompt: `Request: """${text}"""\nCategories you may use: ${Object.keys(CATEGORIES).join(', ')}.\nDistricts you may use (or "Riga" for the whole city): ${Object.keys(DISTRICTS).join(', ')}.\nIf no number is given, use 20. Maximum 100.`,
    schema: obj({
      categories: arr({ type: 'string', enum: Object.keys(CATEGORIES) }),
      district: { type: 'string', enum: ['Riga', ...Object.keys(DISTRICTS)] },
      count: { type: 'integer' },
    }),
    effort: 'low',
    maxTokens: 2000,
  });
  return {
    categories: plan.categories.length ? plan.categories : planFromKeywords(text).categories,
    district: plan.district === 'Riga' ? null : plan.district,
    count: Math.max(1, Math.min(100, plan.count || 20)),
  };
}

function buildQuery({ categories, district }) {
  const where = district ? `(around:1500,${DISTRICTS[district].join(',')})` : `(${RIGA_BBOX})`;
  const lines = categories.map((c) => {
    const [k, v] = CATEGORIES[c];
    // No website tag of any kind, has a name, and is not a chain (chains carry a brand tag).
    return `nwr["${k}"="${v}"]["name"][!"website"][!"contact:website"][!"url"][!"brand"]${where};`;
  });
  return `[out:json][timeout:60];(${lines.join('')});out center tags 400;`;
}

function categoryOf(tags) {
  for (const [name, [k, v]] of Object.entries(CATEGORIES)) if (tags[k] === v) return name;
  return 'other';
}

/**
 * Nominatim search per category inside Riga (or around a district). Returns elements shaped like Overpass
 * results ({ type, id, lat, lon, tags }) so toLead() handles both. Nominatim asks for at most 1 request a second.
 */
const NOMINATIM_URL = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';

async function queryNominatim(plan) {
  const box = plan.district
    ? (([lat, lon]) => [lon - 0.025, lat + 0.015, lon + 0.025, lat - 0.015])(DISTRICTS[plan.district])
    : [23.93, 57.09, 24.33, 56.85];
  const out = [];
  for (const cat of plan.categories) {
    const [, value] = CATEGORIES[cat];
    const url = NOMINATIM_URL + '?' + new URLSearchParams({
      q: `[${value}]`,
      format: 'jsonv2',
      limit: '40',
      extratags: '1',
      addressdetails: '1',
      viewbox: box.join(','),
      bounded: '1',
    });
    const res = await fetch(url, {
      headers: { 'User-Agent': 'OpenSignStudio-LeadScout/0.1 (student project)', Accept: 'application/json' },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const p of await res.json()) {
      const tags = { ...(p.extratags || {}), name: p.name };
      // Nominatim gives the category as class/type; put it back as an OSM tag.
      tags[p.category || p.class] = p.type;
      if (p.address?.road) tags['addr:street'] = p.address.road;
      if (p.address?.house_number) tags['addr:housenumber'] = p.address.house_number;
      if (p.address?.suburb) tags['addr:suburb'] = p.address.suburb;
      if (tags.website || tags['contact:website'] || tags.url || tags.brand) continue;
      out.push({ type: p.osm_type, id: p.osm_id, lat: Number(p.lat), lon: Number(p.lon), tags });
    }
    await new Promise((r) => setTimeout(r, 1100));
  }
  return out;
}

function toLead(el, taskId) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  const street = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ');
  const address = [street, t['addr:city'] || (street ? 'Rīga' : '')].filter(Boolean).join(', ') || null;
  const phone = t.phone || t['contact:phone'] || t['contact:mobile'] || null;
  const email = t.email || t['contact:email'] || null;
  const instagram = t['contact:instagram'] || null;
  const facebook = t['contact:facebook'] || null;
  const missing = ['website (none listed on OpenStreetMap; check before contacting)'];
  if (!t.opening_hours) missing.push('opening hours online');
  missing.push('online booking');
  return {
    name: t.name,
    category: categoryOf(t),
    address,
    district: t['addr:suburb'] || null,
    phone,
    email,
    instagram,
    facebook,
    lat,
    lon,
    source: 'OpenStreetMap',
    source_ref: `osm:${el.type}/${el.id}`,
    missing: missing.join('; '),
    found_by_task: taskId,
  };
}

export async function runAndris(task) {
  const text = `${task.title}\n${task.description || ''}`;
  const plan = aiAvailable() ? await planFromClaude(text) : planFromKeywords(text);

  let elements;
  let via = 'Overpass';
  try {
    elements = (await queryOverpass(buildQuery(plan))).elements || [];
  } catch (overpassErr) {
    // Backup: Nominatim, a different OpenStreetMap service that stays up when Overpass is overloaded.
    try {
      elements = await queryNominatim(plan);
      via = 'Nominatim (Overpass was down)';
    } catch (err) {
      throw new BlockedError(`Every OpenStreetMap search service failed (Overpass: ${overpassErr.message}; Nominatim: ${err.message}). Press Retry later.`);
    }
  }

  // Qualified = has at least one way to contact them.
  const candidates = elements
    .map((el) => toLead(el, task.task_id))
    .filter((l) => l.name && (l.phone || l.email || l.instagram || l.facebook));
  // Leads with an email first: they are the easiest to reach.
  candidates.sort((a, b) => Number(Boolean(b.email)) - Number(Boolean(a.email)));

  let created = 0;
  let withEmail = 0;
  let duplicates = 0;
  for (const c of candidates) {
    if (created >= plan.count) break;
    const { created: isNew } = upsertLead(c);
    if (isNew) {
      created++;
      if (c.email) withEmail++;
    } else duplicates++;
  }

  const where = plan.district || 'Riga';
  const summary =
    created === 0
      ? `No new leads in ${where} for ${plan.categories.join(', ')} (${candidates.length} matches were already in the list or had no contact details). Source: OpenStreetMap via ${via}.`
      : `Found ${created} new leads in ${where} (${withEmail} with email) for ${plan.categories.join(', ')}. ${duplicates} already known. Source: OpenStreetMap via ${via}.`;
  return { summary, outputLink: `/app#leads?task=${task.task_id}` };
}
