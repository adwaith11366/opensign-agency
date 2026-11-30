// Andris, Lead Scout: finds real Riga businesses on OpenStreetMap (free, no key) and keeps those with a need
// he can show evidence for: no website found, only a social page, a broken or weak website, no online booking.
// The AI model (when available) reads the task to pick categories, district and count; otherwise keywords do.

import { aiAvailable, arr, generateJson, obj, str } from '../ai/index.js';
import { db, nowIso } from '../db/index.js';
import { updateLead, upsertLead } from '../db/records.js';
import { assess, pool } from './sitecheck.js';
import { BlockedError } from '../workflow/errors.js';
import { startPackages } from '../workflow/packages.js';
import { addLeads, createProject, logProject } from '../workflow/projects.js';
import { usefulTags } from './facts.js';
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
        signal: AbortSignal.timeout(60000),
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
  bicycle: ['shop', 'bicycle'],
  car_repair: ['shop', 'car_repair'],
  shoes: ['shop', 'shoes'],
  jewelry: ['shop', 'jewelry'],
  optician: ['shop', 'optician'],
  massage: ['shop', 'massage'],
  tattoo: ['shop', 'tattoo'],
  pet: ['shop', 'pet'],
  veterinary: ['amenity', 'veterinary'],
  guest_house: ['tourism', 'guest_house'],
  fitness: ['leisure', 'fitness_centre'],
  furniture: ['shop', 'furniture'],
  tailor: ['shop', 'tailor'],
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
  [/bicycle|bike|velo/i, ['bicycle']],
  [/car repair|garage|auto ?service|autoserv/i, ['car_repair']],
  [/shoe/i, ['shoes']],
  [/jewel|juvel/i, ['jewelry']],
  [/optic|glasses/i, ['optician']],
  [/massage|masāž/i, ['massage']],
  [/tattoo/i, ['tattoo']],
  [/\bpets?\b|zoo/i, ['pet']],
  [/\bvet/i, ['veterinary']],
  [/guest ?house|hotel|hostel/i, ['guest_house']],
  [/gym|fitness|sport/i, ['fitness']],
  [/furnitur|mēbe/i, ['furniture']],
  [/tailor|sewing|šūš/i, ['tailor']],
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

export const namesBusinessKind = (text) => KEYWORDS.some(([re]) => re.test(text));

function planFromKeywords(text) {
  const cats = new Set();
  for (const [re, list] of KEYWORDS) if (re.test(text)) list.forEach((c) => cats.add(c));
  const district = DISTRICT_WORDS.find(([re]) => re.test(text))?.[1] ?? null;
  return {
    categories: cats.size ? [...cats] : Object.keys(CATEGORIES),
    district,
    count: numberIn(text, 20, 100),
  };
}

async function planFromClaude(text) {
  const plan = await generateJson({
    system: 'You turn a lead-search request into search parameters. Use only the listed values.',
    prompt: `Request: """${text}"""\nCategories you may use: ${Object.keys(CATEGORIES).join(', ')}.\nDistricts you may use (or "Riga" for the whole city): ${Object.keys(DISTRICTS).join(', ')}.\nIf the request does not name a kind of business, return every category. If no number is given, use 20. Maximum 100.`,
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
    // Has a name and is not a chain (chains carry a brand tag). Websites are checked afterwards.
    return `nwr["${k}"="${v}"]["name"][!"brand"]${where};`;
  });
  return `[out:json][timeout:60];(${lines.join('')});out center tags 3000;`;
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
      if (tags.brand) continue;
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
  return {
    name: t.name,
    category: categoryOf(t),
    address,
    district: t['addr:suburb'] || null,
    phone,
    email,
    instagram,
    facebook,
    website: t.website || t['contact:website'] || t.url || null,
    hours: t.opening_hours || null,
    details: JSON.stringify(usefulTags(t)),
    lat,
    lon,
    source: 'OpenStreetMap',
    source_ref: `osm:${el.type}/${el.id}`,
    found_by_task: taskId,
  };
}

export async function runAndris(task) {
  const text = `${task.title}\n${task.description || ''}`;
  if (/\b(re-?check|check|verify)\b.*\bleads?\b/i.test(task.title)) return recheckLeads(task);
  // The AI plan is a convenience: if it fails, the keywords in the task still work.
  const plan = aiAvailable() ? await planFromClaude(text).catch(() => planFromKeywords(text)) : planFromKeywords(text);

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

  // Qualified = new to us, independent (the same name 3 or more times is a chain), and with a way to contact them.
  const known = new Set(db.prepare('SELECT source_ref FROM leads').all().map((r) => r.source_ref));
  const all = elements.map((el) => toLead(el, task.task_id)).filter((l) => l.name);
  const times = new Map();
  for (const l of all) times.set(l.name.toLowerCase(), (times.get(l.name.toLowerCase()) || 0) + 1);
  const seen = new Set();
  const fresh = all.filter((l) => {
    const key = `${l.name}|${l.address}`.toLowerCase();
    if (known.has(l.source_ref) || seen.has(key) || times.get(l.name.toLowerCase()) >= 3) return false;
    seen.add(key);
    return l.phone || l.email || l.instagram || l.facebook;
  });
  // Leads with an email first, then alternate businesses without and with a website so both kinds are found.
  fresh.sort((a, b) => Number(Boolean(b.email)) - Number(Boolean(a.email)));
  const none = fresh.filter((l) => !l.website);
  const some = fresh.filter((l) => l.website);
  const queue = [];
  for (let k = 0; k < Math.max(none.length, some.length); k++) queue.push(...[none[k], some[k]].filter(Boolean));

  // The shops go to the rest of the team while the search goes on: the first 5 at once, then every 10.
  const listOnly = /\b(list only|only (a |the )?list|leads only|only leads)\b/i.test(text);
  let projectId = task.project_id;
  if (!projectId) {
    projectId = createProject({ taskId: task.task_id, title: task.title, wanted: plan.count }).id;
    logProject(projectId, 'Mara', `Opened this project for Andris's search (${plan.count} wanted). The shops he finds go to the rest of the team as he finds them.`);
  }
  const team = !listOnly && aiAvailable();
  const pending = [];
  const handed = [];
  const flush = () => {
    if (!pending.length) return;
    const group = pending.splice(0);
    const tasks = team ? startPackages(group, { parentTask: { ...task, project_id: projectId }, projectId }) : (addLeads(projectId, group), []);
    handed.push(...tasks);
    logProject(projectId, 'Andris', `Found ${created} of ${plan.count} so far: ${group.map((l) => l.name).join(', ')}.${tasks.length ? ` Handed to ${tasks.map((t) => `${t.agent} (${t.task_id})`).join(', ')}.` : ''}`);
  };
  const byNeed = {};
  const saved = [];
  let created = 0;
  let checked = 0;
  let withEmail = 0;
  await pool(queue.slice(0, 250), 6, async (l) => {
    if (created >= plan.count) return 'stop';
    const a = await assess(l);
    checked++;
    if (!a.need || created >= plan.count) return undefined;
    const put = upsertLead({ ...l, ...a, missing: `${a.need}. ${a.evidence}` });
    if (put.created) {
      saved.push(put.lead);
      pending.push(put.lead);
      created++;
      if (pending.length >= (handed.length ? 10 : 5)) flush();
      if (l.email) withEmail++;
      byNeed[a.need] = (byNeed[a.need] || 0) + 1;
    }
    return undefined;
  });

  const where = plan.district || 'Riga';
  const kinds = Object.entries(byNeed).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(', ');
  flush();
  const then = handed.length ? ` They went to the team in groups as they were found: ${handed.length} task(s) for Liva, Elina and Janis; Arturs, Rita and Oskars follow.` : '';
  const summary = created
    ? `Found ${created} real businesses in ${where} that seem to need our help (${withEmail} with email): ${kinds}. Checked ${checked}. Source: OpenStreetMap via ${via}.${then}`
    : `No new businesses with a clear need in ${where} (checked ${checked}; ${all.length} listed). Try another kind of business or district. Source: OpenStreetMap via ${via}.`;
  return { summary, outputLink: `/app#project?id=${projectId}` };
}

/** Check leads already in the list again: those never checked first, then the oldest checks. */
async function recheckLeads(task) {
  const leads = db.prepare("SELECT * FROM leads WHERE status NOT IN ('Dismissed','Do not contact') ORDER BY checked_at IS NOT NULL, checked_at LIMIT 60").all();
  if (!leads.length) throw new BlockedError('There are no leads to check yet. Assign a search first.');
  let solved = 0;
  await pool(leads, 6, async (l) => {
    const a = await assess(l);
    const gone = !a.need && ['New', 'Draft ready'].includes(l.status);
    if (!a.need) solved++;
    updateLead(l.id, {
      need: a.need || 'No clear need',
      score: a.score,
      evidence: a.evidence,
      missing: a.need ? `${a.need}. ${a.evidence}` : a.evidence,
      checked_at: nowIso(),
      ...(a.website && !l.website ? { website: a.website } : {}),
      ...(gone ? { status: 'No need found' } : {}),
    });
  });
  return { summary: `Checked ${leads.length} leads again: ${leads.length - solved} still seem to need help, ${solved} have no clear need.`, outputLink: `/app#leads` };
}
