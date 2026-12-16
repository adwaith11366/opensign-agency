// The client's live studio: in their own login, the client sees their website and asks Arturs for changes
// in plain words. Arturs reads the request, changes the draft (words, colours, photos, sections or a whole
// new look) while the client watches the steps, and the preview reloads with the result. Only the draft
// changes: a site already online goes through the team, and the Boss sees every request in the workspace.

import { db, nowIso } from '../db/index.js';
import { generateJson, obj, str, arr, aiAvailable } from '../ai/index.js';
import { getLead, getOutput, editOutput } from '../db/records.js';
import { DEFAULT_ORDER, SECTION_NAMES } from '../employees/cinematic.js';
import { motionFor, pickMotion } from '../employees/motion.js';
import { SUBJECTS, hasPhotoFor } from '../photos/dishes.js';
export { hasPhotoFor };
import { contrast, fitColour } from '../employees/brand.js';
import { getWorkspace, placeOwnPhotos, say, writePages } from './workspaces.js';
import { clearOwnWords } from './clientcontent.js';
import { getDetails, saveDetails } from '../employees/sitebuild.js';

export class StudioError extends Error {}

const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const PER_DAY = 15; // changes a client can ask for in one day
const STALE = 10 * 60 * 1000; // a change still "working" after this long has failed (the server restarted)
const yes = (v) => /^(yes|true|y)$/i.test(String(v || '').trim());
const HEX = /^#[0-9a-f]{6}$/i;

const extraOf = (id) => parse(db.prepare('SELECT extra FROM workspaces WHERE id = ?').get(id)?.extra, {});
function setLive(id, live) {
  const extra = extraOf(id);
  db.prepare('UPDATE workspaces SET extra = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...extra, live: { ...(extra.live || {}), ...live } }), nowIso(), id);
}

/** What the client's studio shows: the change being made now, or the last one. */
export function liveState(workspaceId) {
  const live = extraOf(workspaceId).live || null;
  if (live?.state === 'working' && Date.now() - Date.parse(live.at) > STALE) return { ...live, state: 'failed', reply: 'That change stopped half-way. Please ask again.' };
  return live;
}

/**
 * The first time a client opens their page: a welcome from Arturs, with their website when there is one.
 * Also links the demo site the agency already made for them, if the workspace has none of its own yet.
 */
export function welcome(workspaceId) {
  let w = getWorkspace(workspaceId);
  if (!w || w.extra.welcomedAt) return;
  if (!w.site_output_id) {
    const demo = db.prepare("SELECT id, client_slug FROM outputs WHERE kind = 'site' AND lead_id = ? AND status != 'rejected' AND (body LIKE '%\"template\": \"cinematic\"%' OR body LIKE '%\"template\":\"cinematic\"%') ORDER BY id DESC LIMIT 1").get(w.lead_id);
    if (demo) db.prepare('UPDATE workspaces SET site_output_id = ?, extra = ? WHERE id = ?').run(demo.id, JSON.stringify({ ...w.extra, slug: w.extra.slug || demo.client_slug }), w.id);
  }
  w = getWorkspace(workspaceId);
  db.prepare('UPDATE workspaces SET extra = ? WHERE id = ?').run(JSON.stringify({ ...w.extra, welcomedAt: nowIso() }), w.id);
  say(w.id, 'Arturs', w.site_output_id
    ? `Welcome, ${w.lead.name}! I'm Arturs, your web developer at OpenSign AI. Here is the website we made for you. Look around, then tell me what you would like different: the words, the colours, the photos, a section to add or hide. I change it right here while you watch.`
    : `Welcome, ${w.lead.name}! I'm Arturs, your web developer at OpenSign AI. Your website is not built yet. Tell me what you would like it to have and I will start from that.`, 'client');
}

/** The client asks for a change. It starts now and runs in the background; the page follows its steps. */
export function requestChange(workspaceId, text) {
  const t = String(text || '').trim().slice(0, 1500);
  if (t.length < 3) throw new StudioError('Tell Arturs what you would like changed.');
  const w = getWorkspace(workspaceId);
  if (!w) throw new StudioError('Workspace not found.');
  say(w.id, 'Client', `Live change: ${t}`, 'client');
  const live = liveState(w.id);
  if (live?.state === 'working') throw new StudioError('Arturs is still working on your last change. Wait a moment, then ask again.');
  if (w.status === 'Published') return answer(w.id, 'Your website is online now, so I have passed this to the team: they change the live site after checking it with you.', { team: t });
  if (!w.site_output_id) return answer(w.id, 'I have noted this. Your website is not built yet; the team builds it with your wishes and you will see it here.', { team: t });
  if (!aiAvailable()) return answer(w.id, 'I have passed this to the team; they will make the change and you will see it here.', { team: t });
  const day = nowIso().slice(0, 10);
  const count = w.extra.liveDay === day ? w.extra.liveCount || 0 : 0;
  if (count >= PER_DAY) return answer(w.id, `That is ${PER_DAY} changes today, the most I can make in a day. I have passed this one to the team.`, { team: t });
  // Arturs asked something before he could do the last request: this message is the client's answer to it.
  const request = live?.state === 'asking' && live.pending
    ? `${live.pending}\n\nYou asked the client: ${live.reply}\nThe client answered: ${t}`
    : t;
  db.prepare('UPDATE workspaces SET extra = ? WHERE id = ?').run(JSON.stringify({ ...w.extra, liveDay: day, liveCount: count + 1 }), w.id);
  setLive(w.id, { state: 'working', request, at: nowIso(), reply: '', pending: null, missing: [], steps: [{ text: 'Reading your request', done: false }] });
  // The work runs on its own; the client's page asks every few seconds how it is going.
  runChange(w.id, request).catch((err) => answer(w.id, `I could not make that change (${String(err.message).slice(0, 160)}). I have passed it to the team.`, { team: t, failed: true }));
  return liveState(w.id);
}

function answer(id, reply, { team = null, failed = false } = {}) {
  setLive(id, { state: failed ? 'failed' : 'done', reply, at: nowIso() });
  say(id, 'Arturs', reply, 'client');
  if (team) say(id, 'Arturs', `The client asked for a change I did not make live: "${team}"`);
  return liveState(id);
}

/** Arturs stops and asks: nothing on the site changes until the client answers (or uploads what is missing). */
function ask(id, request, reply, missing = []) {
  setLive(id, { state: 'asking', pending: request, missing, reply, at: nowIso(), steps: [] });
  say(id, 'Arturs', reply, 'client');
  return liveState(id);
}

const askFor = (missing) => {
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}`;
  return `I don't have a photo of ${list} yet, and I'd rather not put a random picture in its place. Could you upload ${missing.length === 1 ? 'one' : 'them'} with the "Upload a photo" button below? Or tell me "use a similar photo" and I'll use the closest one we have.`;
};

function step(id, text, finishPrevious = true) {
  const steps = (extraOf(id).live?.steps || []).map((s) => (finishPrevious ? { ...s, done: true } : s));
  setLive(id, { steps: [...steps, { text, done: false }] });
}

async function runChange(id, request) {
  const w = getWorkspace(id);
  const o = getOutput(w.site_output_id);
  const prev = parse(o?.body, null);
  if (!prev?.slug) throw new Error('the website file is missing');
  const sections = [...new Set([...DEFAULT_ORDER, ...(prev.layout?.order || [])])].filter((k) => SECTION_NAMES[k]).map((k) => `${k} (${SECTION_NAMES[k]})`).join(', ');
  const own = w.materials.filter((m) => m.role !== 'video');
  const plan = await generateJson({
    system: `You are Arturs, web developer at OpenSign AI, changing a client's draft website live while they watch. Decide what to change for the request, and answer the client in one or two friendly sentences, in first person, saying what you are changing. You can: rewrite wording (words), give a whole new style of fonts, colours and layout (newLook), choose new photos (newPhotos), give the site different animations (newMotion: how sections and photos appear, the opening title, buttons, tempo), set the main or background colour, hide or show sections. Sections: ${sections}.
Before you change anything, check you have what the request needs. Never fill a gap with a guess or a random picture: ask instead.
- Every specific thing the client wants shown in a photo, or added as a dish, drink, product or service (it gets a photo on the site), goes in "pictured", one per item, named plainly (for example "Coca-Cola", "our logo", "our terrace"). The system checks whether a real photo exists.
- If you need information you do not have (prices, facts, which item they mean, the exact words), put one short question in "question" and change nothing yet.
- Set goAhead to yes only when the client has said to go ahead without what was missing (for example "use a similar photo", "do it without", "any photo is fine").
Never invent facts about the business (prices, awards, history). If something cannot be done here (a new domain, online payments, designing a logo), say the team will take it up and change nothing for it. Use the client's language.`,
    prompt: `Business: ${w.lead.name} (${w.lead.category || 'business'})\nClient's request: """${request}"""\nTheir own photos: ${own.map((m) => `${m.role}${m.alt ? `: ${m.alt}` : ''}`).join('; ') || 'none'}\nOur photo library has photos of: ${SUBJECTS.join(', ')}\nCurrent favourites on the site: ${(prev.copy?.signatures || []).map((x) => x.title).join(', ')}\nCurrently hidden sections: ${(prev.layout?.hidden || []).join(', ') || 'none'}\nCurrent colours: main ${prev.brand?.colors?.accent || '?'}, background ${prev.brand?.colors?.bg || '?'}`,
    schema: obj({
      reply: str('One or two sentences to the client: what you are changing'),
      words: str('yes or no: change the wording'),
      wordsChange: str('What to change in the wording, plainly, or empty'),
      newLook: str('yes or no: a whole new style'),
      newPhotos: str('yes or no: new photos'),
      newMotion: str('yes or no: different animations'),
      accent: str('Main colour as #rrggbb if the client asked for one, else empty'),
      background: str('Background colour as #rrggbb if asked, else empty'),
      hide: arr(str('Section id to hide')),
      show: arr(str('Section id to show')),
      teamNote: str('What the team must do by hand, or empty'),
      pictured: arr(str('A specific thing to show in a photo or add as an item')),
      question: str('One short question if you need something from the client first, else empty'),
      goAhead: str('yes or no: the client said to go ahead without what was missing'),
    }),
  });
  // Ask first: missing information, or a photo we do not have.
  const goAhead = yes(plan.goAhead);
  const missing = [...new Set((Array.isArray(plan.pictured) ? plan.pictured : []).map((x) => String(x).trim()).filter(Boolean))].filter((x) => !hasPhotoFor(x, own));
  if (!goAhead && String(plan.question || '').trim()) return ask(id, request, String(plan.question).trim().slice(0, 500), missing);
  if (!goAhead && missing.length) return ask(id, request, askFor(missing), missing);
  const lead = getLead(w.lead_id);
  let spec = prev;
  const look = yes(plan.newLook), photos = yes(plan.newPhotos), words = yes(plan.words) && String(plan.wordsChange || '').trim();
  if (look || photos || words) {
    step(id, [words && 'Rewriting the words', look && 'Designing a new look', photos && 'Choosing new photos'].filter(Boolean).join(', '));
    // The client asked for new words: their own typed texts give way to Arturs's.
    const theirWords = getDetails(w.lead_id).site;
    if (words) clearOwnWords(w.lead_id);
    const { buildCinematicSite } = await import('../employees/sitebuild.js');
    const built = await buildCinematicSite(lead, { previous: prev, slug: prev.slug, demo: prev.demo ?? true, newLook: look, newPhotos: photos, change: words || undefined });
    // What the workspace set (ordering, its own sections) stays; a new look brings its own layout.
    spec = { ...prev, ...built, ordering: prev.ordering, workspace: prev.workspace, layout: look ? { ...built.layout, custom: prev.layout?.custom || [] } : prev.layout };
    // New photos start a new base; new words may bring new favourites with their own library photos.
    if (photos) { spec.libraryPhotos = null; spec.libraryVideo = built.video ?? null; }
    else if (words && spec.libraryPhotos) spec.libraryPhotos = { ...spec.libraryPhotos, signatures: (built.photos?.signatures || []).map((x, i) => (String(x).startsWith('/media/') ? spec.libraryPhotos.signatures?.[i] ?? x : x)) };
    placeOwnPhotos(spec, own);
    // A new favourite the request brought in, with no real photo for it: ask instead of showing a random one.
    const before = new Set((prev.copy?.signatures || []).map((x) => String(x.title).toLowerCase()));
    const unphotographed = (spec.copy?.signatures || []).map((x) => x.title).filter((t) => t && !before.has(String(t).toLowerCase()) && !hasPhotoFor(t, own));
    if (!goAhead && unphotographed.length) {
      // Nothing changes while Arturs asks: the client's own words come back.
      if (words) saveDetails(w.lead_id, { ...getDetails(w.lead_id), site: theirWords });
      return ask(id, request, askFor(unphotographed), unphotographed);
    }
  }
  // Different animations: a motion style clearly unlike the one it had (a new look brings its own already).
  if (yes(plan.newMotion) && !look) {
    step(id, 'Choosing new animations');
    spec = { ...spec, motion: pickMotion({ category: spec.business?.category, seed: `${spec.slug}:${Date.now()}`, avoid: motionFor(spec) }) };
  }
  const design = applyDesign(spec, plan);
  for (const what of design.did) step(id, what);
  spec = design.spec;
  step(id, 'Building your page');
  writePages(getWorkspace(id), spec, false);
  editOutput(o.id, { body: JSON.stringify(spec, null, 2) });
  if (String(plan.teamNote || '').trim()) say(id, 'Arturs', `From the client's live change, for the team: ${String(plan.teamNote).trim().slice(0, 500)}`);
  setLive(id, { steps: (extraOf(id).live?.steps || []).map((s) => ({ ...s, done: true })), version: Date.now() });
  return answer(id, String(plan.reply || 'Done. Have a look.').trim().slice(0, 600));
}

/** The colour and section changes of a plan (no AI needed). Returns the new spec and the steps taken. */
export function applyDesign(spec, plan) {
  const did = [];
  const accent = HEX.test(plan.accent || '') ? plan.accent : null, bg = HEX.test(plan.background || '') ? plan.background : null;
  if (accent || bg) {
    did.push('Changing the colours');
    spec = { ...spec, brand: { ...spec.brand, colors: recolour({ ...spec.brand.colors }, accent, bg) } };
  }
  const valid = (list) => (Array.isArray(list) ? list : []).map((k) => String(k).trim().split(/\s/)[0]).filter((k) => SECTION_NAMES[k] || spec.layout?.custom?.some((c) => c.id === k));
  const hide = valid(plan.hide), show = valid(plan.show);
  if (hide.length || show.length) {
    did.push('Arranging the sections');
    const order = spec.layout?.order?.length ? [...spec.layout.order] : [...DEFAULT_ORDER];
    for (const k of show) if (!order.includes(k)) order.push(k);
    const hidden = [...new Set([...(spec.layout?.hidden || []), ...hide])].filter((k) => !show.includes(k));
    spec = { ...spec, layout: { ...(spec.layout || {}), order, hidden, custom: spec.layout?.custom || [] } };
  }
  return { spec, did };
}

/** Their main and background colours, with text recoloured to stay readable. */
function recolour(col, accent, bg) {
  if (bg) {
    col.bg = bg;
    col.bg2 = bg;
    const dark = contrast('#ffffff', bg) > contrast('#111111', bg);
    col.ink = dark ? '#f6f1ea' : '#1c1612';
    col.muted = fitColour(dark ? '#cfc6bb' : '#5a5048', bg, 4.6);
    col.soft = dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';
    col.field = dark ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.6)';
  }
  if (accent) {
    col.accent = fitColour(accent, col.bg);
    col.accent2 = fitColour(accent, col.bg, 4.5);
  } else if (bg) {
    col.accent = fitColour(col.accent, col.bg);
  }
  col.onAccent = contrast('#ffffff', col.accent) >= contrast('#111111', col.accent) ? '#ffffff' : '#111111';
  return col;
}
