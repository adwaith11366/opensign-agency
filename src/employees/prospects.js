// The batch work for found businesses: Elina's emails and messages, Arturs's demo websites.
// (Liva, Janis, Rita and Oskars: see crew.js.)
// Facts (name, address, phone, hours) come straight from OpenStreetMap; the AI only writes the wording.

import { join } from 'node:path';
import { arr, generateJson, obj, str } from '../ai/index.js';
import { db } from '../db/index.js';
import { addOutput, getLead, updateLead } from '../db/records.js';
import { BlockedError } from '../workflow/errors.js';
import { PROSPECT, demoUrl, leadsOf, nextStage, needsSite, needsWriting, prospectSlug } from '../workflow/packages.js';
import { AGENCY_CONTEXT, SITES_DIR, bossName, bossTone, outreachLanguage, writeFile } from './common.js';
import { withoutKit } from './kit.js';
import { freshTags, hoursLines, parseHours, usefulTags } from './facts.js';
import { buildCinematicSite, writeSite } from './sitebuild.js';

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const aiLang = () => (/^latvian/i.test(outreachLanguage()) ? 'lv' : /^russian/i.test(outreachLanguage()) ? 'ru' : 'en');

/** Run batches one after another; what a batch left undone is tried again one by one. */
export async function inBatches(list, size, undone, fn) {
  const errors = [];
  for (const batch of chunks(list, size)) {
    try { await fn(batch); } catch (err) { errors.push(err.message); }
  }
  // Nothing more to try when the day's free AI is used up.
  if (!errors.some((e) => /daily AI limit|API key/i.test(e))) {
    for (const one of list.filter((l) => undone(getLead(l.id)))) {
      try { await fn([one]); } catch (err) { errors.push(err.message); }
    }
  }
  return errors;
}

/** The AI's subject line, unless it is empty or a stand-in word (MISSING, N/A, TBD, Subject...). */
export const goodSubject = (s, fallback) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length < 6 || /^(missing|n\/?a|none|null|undefined|tbd|todo|subject|no subject|placeholder)\b/i.test(t) || /\[[^\]]*\]/.test(t) ? fallback : t.slice(0, 150); };
export const PLACEHOLDER = /\[[^\]]*\]|\bplaceholder\b/i;
const withoutToken = (s) => String(s || '').replace(/[[{]+\s*DEMO_LINK\s*[\]}]+/gi, '');
export const isWritingBatch = (t) => /^Prepare emails and messages/.test(t.title);
export const isSiteBatch = (t) => /^Build demo websites/.test(t.title);

// Elina -----------------------------------------------------------------------

const OPT_OUT = { en: 'Reply "no thanks" and we won\'t write again.', lv: 'Atbildiet "nē, paldies", un mēs vairs nerakstīsim.', ru: 'Ответьте "нет, спасибо", и мы больше не напишем.' };

/** Put the demo link in, exactly once, and make sure the opt-out line is there. */
export function finishText(text, url, lang = 'en') {
  let t = String(text || '').replace(/\r\n/g, '\n').trim().replace(/\{+\s*DEMO_LINK\s*\}+|\[\s*DEMO_LINK\s*\]/gi, 'DEMO_LINK');
  if (t.includes('DEMO_LINK')) {
    let first = true;
    t = t.replace(/DEMO_LINK/g, () => { const r = first ? url : 'the page above'; first = false; return r; });
  } else t += `\n\n${url}`;
  if (!/no,? thanks|nē,? paldies|нет,? спасибо/i.test(t)) t += `\n\n${OPT_OUT[lang] || OPT_OUT.en}`;
  return t;
}

export async function writeForLeads(task) {
  const todo = leadsOf(task).filter(needsWriting);
  if (!todo.length) return { summary: 'Every business in this list already has its email and message.', outputLink: '/app#leads' };
  const tone = bossTone();
  let emails = 0;
  let messages = 0;
  const errors = await inBatches(todo, 3, needsWriting, async (batch) => {
    const out = await generateJson({
      system: `You are Elina, outreach writer at OpenSign AI.\n${AGENCY_CONTEXT}\nFor each business write an email and a shorter message (for phone, Instagram or Facebook). Rules for both:
- Personal and plain; email under 110 words, message under 50 words. No hard sell, no emoji.
- Say we found them on public maps (OpenStreetMap).
- Say we made a free demo website for them to look at, and put the token DEMO_LINK exactly once where its address goes. Never write any other address.
- Say the opening hours and contact details on it come from their public map listing, so they should tell us what is wrong.
- Use only the need given. "No website found" or "Only a social page": say we couldn't find a website listed; never say they have none. "Website does not open": say we had trouble opening it. Otherwise mention the one finding kindly.
- End the email with one easy yes or no question, then: Reply "no thanks" and we won't write again.
- Sign the email as: ${bossName()}. Never claim things we don't know (reviews, customers, revenue). Never promise a price or date.${tone ? `\nMatch the founder's tone, shown in this sample:\n${tone}` : ''}`,
      prompt: `Language: ${outreachLanguage()}.\n${batch.map((l) => `- lead_id ${l.id}: ${l.name} (${l.category || 'business'}, ${l.address || 'Riga'}). Need: ${l.missing || l.need || 'no website listed'}`).join('\n')}`,
      schema: obj({ items: arr(obj({ lead_id: { type: 'integer' }, subject: str(), email: str(), message: str() })) }),
    });
    for (const m of out.items) {
      const found = batch.find((l) => l.id === m.lead_id);
      const lead = found && getLead(found.id);
      if (!lead || !needsWriting(lead) || !m.email || !m.message || PLACEHOLDER.test(withoutToken(m.email) + withoutToken(m.message))) continue;
      const url = demoUrl(lead);
      const subject = goodSubject(m.subject, `A demo website for ${lead.name}`);
      const base = { task_id: task.task_id, agent: 'Elina', lead_id: lead.id, client_slug: prospectSlug(lead), status: 'draft' };
      if (lead.email) {
        addOutput({ ...base, kind: 'outreach', title: `${lead.name}: ${subject}`, platform: 'Email', body: `Subject: ${subject}\n\n${finishText(m.email, url, aiLang())}` });
        emails++;
      }
      addOutput({ ...base, kind: 'message', title: `Message for ${lead.name}`, platform: lead.instagram ? 'Instagram DM' : lead.facebook ? 'Facebook message' : 'Phone message', body: finishText(m.message, url, aiLang()) });
      messages++;
      if (['New', 'Preparing'].includes(lead.status)) updateLead(lead.id, { status: 'Draft ready' });
    }
  });
  const missing = leadsOf(task).filter(needsWriting);
  if (missing.length) throw new BlockedError(`Wrote ${messages} of ${todo.length}. Still missing: ${missing.map((l) => l.name).join(', ')}. ${errors[0] || 'The AI skipped them.'} Press Retry to do only those.`);
  return { summary: `Wrote ${emails} email(s) and ${messages} message(s), each with its demo link. ${messages - emails ? `${messages - emails} business(es) have no email address listed, so they have a message only. ` : ''}They wait for your approval.`, outputLink: task.project_id ? `/app#project?id=${task.project_id}` : `/app#package?leads=${todo.map((l) => l.id).join(',')}` };
}

// Arturs ----------------------------------------------------------------------

// Liva chooses one of these for each demo.
export const LOOKS = {
  food: { about: 'warm browns and orange, classic serif: cafes, restaurants, bakeries', main: '#c2571a', dark: '#3a2418', heading_font: 'Playfair Display', body_font: 'Source Sans 3' },
  beauty: { about: 'soft rose, elegant serif: salons, beauty, massage', main: '#b04a72', dark: '#3b2030', heading_font: 'Cormorant Garamond', body_font: 'Mulish' },
  green: { about: 'fresh green, gentle serif: flowers, pets, organic, garden', main: '#2e7d4f', dark: '#173326', heading_font: 'Lora', body_font: 'Nunito Sans' },
  trade: { about: 'clear blue, sturdy sans: repairs, bikes, cars, gyms', main: '#1f6fb2', dark: '#14263a', heading_font: 'Barlow', body_font: 'Barlow' },
  shop: { about: 'violet, modern sans: shops, fashion, furniture, gifts', main: '#5a4fb0', dark: '#231f42', heading_font: 'Poppins', body_font: 'Inter' },
  health: { about: 'calm teal, clean sans: dentists, opticians, vets, clinics', main: '#0f7c86', dark: '#0d2f36', heading_font: 'Manrope', body_font: 'Manrope' },
  night: { about: 'dark with gold, bold sans: bars, pubs, tattoo, nightlife', main: '#c99a2e', dark: '#141414', heading_font: 'Oswald', body_font: 'Lato' },
  sunny: { about: 'bright yellow and red, friendly rounded: fast food, kids, ice cream', main: '#d9480f', dark: '#3d2b00', heading_font: 'Fredoka', body_font: 'Nunito' },
};
const THEMES = LOOKS;
export const defaultLook = (lead) => THEME_OF[lead.category] || 'shop';
const THEME_OF = { cafe: 'food', restaurant: 'food', bar: 'food', pub: 'food', fast_food: 'food', bakery: 'food', pastry: 'food', hairdresser: 'beauty', beauty: 'beauty', massage: 'beauty', tattoo: 'trade', florist: 'green', pet: 'green', veterinary: 'health', dentist: 'health', optician: 'health', bicycle: 'trade', car_repair: 'trade', fitness: 'trade', furniture: 'shop' };

/** Everything we know for certain about a business, read again from OpenStreetMap when it can be reached. */
export async function factsFor(lead) {
  const tags = await freshTags(lead.source_ref);
  const hours = tags?.opening_hours || lead.hours || null;
  const details = tags ? usefulTags(tags) : JSON.parse(lead.details || '{}');
  if (tags) updateLead(lead.id, { hours, details: JSON.stringify(details) });
  return { hours, details, checkedLive: Boolean(tags) };
}

const EXAMPLES = { food: ['Coffee', 'Cakes', 'Lunch'], beauty: ['Haircut', 'Styling', 'Treatment'], green: ['Seasonal choice', 'Gifts', 'Orders'], trade: ['Service', 'Repairs', 'Advice'], shop: ['New arrivals', 'Gifts', 'Orders'], health: ['Visit', 'Check-up', 'Consultation'] };
function plainWords(lead) {
  const kind = String(lead.category || 'business').replace(/_/g, ' ');
  const street = String(lead.address || 'Riga').replace(/\s*\d[^,]*/, '');
  return {
    tagline: `${kind[0].toUpperCase()}${kind.slice(1)}, ${street}`,
    about: `${lead.name} is at ${lead.address || 'Riga'}. Your own introduction goes here.`,
    items: EXAMPLES[THEME_OF[lead.category] || 'shop'].map((name) => ({ name, description: 'Your own description goes here.' })),
  };
}

/** The look Liva chose for this business, or the usual one for its kind. */
const lookOf = (lead) => { try { const k = JSON.parse(db.prepare("SELECT body FROM outputs WHERE lead_id = ? AND kind = 'look' ORDER BY id DESC LIMIT 1").get(lead.id)?.body || '{}').look; return LOOKS[k] ? k : defaultLook(lead); } catch { return defaultLook(lead); } };

export function prospectPage(lead, facts, words, lang = 'en') {
  const week = parseHours(facts.hours);
  return {
    demo: true,
    business_name: lead.name,
    lang,
    tagline: words.tagline,
    about: words.about,
    items: words.items.slice(0, 6).map((i) => ({ name: i.name, description: i.description, price: '' })),
    hours: hoursLines(week, lang) || [facts.hours || '[Opening hours - confirm with owner]'],
    hours_spec: week,
    address: lead.address || 'Rīga',
    phone: String(lead.phone || '').split(/[;,]/)[0].trim(),
    email: String(lead.email || '').split(/[;,\s]/)[0].trim(),
    lat: lead.lat,
    lon: lead.lon,
    theme: (({ about, ...t }) => t)(LOOKS[lookOf(lead)]),
    source: `OpenStreetMap, ${facts.checkedLive ? 'read' : 'saved'} ${new Date().toISOString().slice(0, 10)}`,
  };
}

export async function buildProspectSites(task) {
  const todo = leadsOf(task).filter(needsSite);
  if (!todo.length) return { summary: 'Every business in this list already has a demo website.', outputLink: '/app#websites' };
  const lang = aiLang();
  let built = 0;
  let withHours = 0;
  // One business at a time: each gets its own look, photos and words.
  const errors = await inBatches(todo, 1, needsSite, async ([one]) => {
    const lead = getLead(one.id);
    if (!lead || !needsSite(lead)) return;
    const spec = await buildCinematicSite(lead, { slug: prospectSlug(lead), demo: true });
    const file = `draft-${task.task_id.toLowerCase()}.html`;
    const path = writeSite(spec, file);
    addOutput({ task_id: task.task_id, agent: 'Arturs', kind: 'site', title: `Demo site: ${lead.name}`, platform: PROSPECT, body: JSON.stringify(spec, null, 2), path, lead_id: lead.id, client_slug: spec.slug, status: 'draft' });
    built++;
    if (spec.business.hours) withHours++;
  });
  const old = async (batch) => {
    const facts = new Map();
    for (const l of batch) facts.set(l.id, await factsFor(l));
    // Without Arturs's usual kit: it tells him to leave placeholders, which a demo must not have.
    const out = await withoutKit(() => generateJson({
      system: `You are Arturs, web builder at OpenSign AI. Write the wording of a demo website for each business.
Use only the facts given. Items are typical things this kind of business sells, written as neutral examples the owner will replace; no prices, no claims. Never invent history, awards, reviews, numbers, staff or ingredients. Never mention opening hours, contact details, OpenSign AI or websites. Plain words; no travel-guide phrases such as cozy, haven, delightful, welcoming.
Write real, finished sentences. Never write placeholders or square brackets, whatever else you were told: when a fact is missing, leave it out. A tagline can simply say what it is and where, for example "Cafe on Baznicas iela, Riga".
If the business name shows what it really sells, go by the name. Language of every text: ${outreachLanguage()}.`,
      prompt: batch.map((l) => `- lead_id ${l.id}: ${l.name}; kind: ${l.category}; address: ${l.address || 'Riga'}; facts: ${JSON.stringify(facts.get(l.id).details)}`).join('\n'),
      schema: obj({ sites: arr(obj({ lead_id: { type: 'integer' }, tagline: str('One short line'), about: str('Two sentences'), items: arr(obj({ name: str(), description: str('One short sentence') })) })) }),
    }));
    for (const raw of out.sites) {
      const found = batch.find((l) => l.id === raw.lead_id);
      const lead = found && getLead(found.id);
      if (!lead || !needsSite(lead)) continue;
      const usable = raw.items?.length && ![raw.tagline, raw.about, ...raw.items.flatMap((i) => [i.name, i.description])].some((x) => !x?.trim() || PLACEHOLDER.test(x));
      // Second try still unusable: plain words that are certainly true, so the demo exists and the Boss can edit it.
      const s = usable ? raw : batch.length === 1 && lang === 'en' ? plainWords(lead) : null;
      if (!s) continue;
      const page = prospectPage(lead, facts.get(lead.id), s, lang);
      const slug = prospectSlug(lead);
      const file = `draft-${task.task_id.toLowerCase()}.html`;
      writeFile(join(SITES_DIR, slug), file, renderSite(slug, page));
      addOutput({ task_id: task.task_id, agent: 'Arturs', kind: 'site', title: `Demo site: ${lead.name}`, platform: PROSPECT, body: JSON.stringify(page, null, 2), path: `/sites/${slug}/${file}`, lead_id: lead.id, client_slug: slug, status: 'draft' });
      built++;
      if (page.hours_spec) withHours++;
    }
  };
  void old;
  const missing = leadsOf(task).filter(needsSite);
  if (missing.length) throw new BlockedError(`Built ${built} of ${todo.length}. Still missing: ${missing.map((l) => l.name).join(', ')}. ${errors[0] || 'The AI skipped them.'} Press Retry to do only those.`);
  const rita = nextStage(task, 'Rita');
  const oskars = nextStage(task, 'Oskars');
  return { summary: `Built ${built} demo website(s); ${withHours} show real opening hours with bookable times${built > withHours ? ', the others ask the owner to confirm' : ''}. Rita adds the chatbots (${rita?.task_id}) and Oskars checks them (${oskars?.task_id}). They are private until you approve them.`, outputLink: task.project_id ? `/app#project?id=${task.project_id}` : `/app#package?leads=${todo.map((l) => l.id).join(',')}` };
}
