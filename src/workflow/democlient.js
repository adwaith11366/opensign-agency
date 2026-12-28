// The demo client: a made-up café ("Demo Kafejnīca") with a finished demo website, a client login (two-step login
// always on), a profile, a chosen plan, a quote request, a few bookings and messages, so a lecturer or visitor can
// try the client side without seeing any real business. Every address in it is on the reserved .example domain,
// so nothing can ever be emailed to anyone. Making it again resets the password and the two-step key.

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { db, getSetting, nowIso, setSetting } from '../db/index.js';
import { addOutput, upsertLead } from '../db/records.js';
import { renderCinematic } from '../employees/cinematic.js';
import { SITES_DIR, writeFile } from '../employees/common.js';
import { forceMfa } from '../security/mfa.js';
import { createClientLogin, saveClientProfile } from './clients.js';
import { choosePlan, requestQuote } from './plans.js';
import { ensureWorkspace, getWorkspace, say } from './workspaces.js';

export const DEMO_SLUG = 'demo-kafejnica';
export const DEMO_LOGIN = 'demo-client@opensign.example';
const SPEC = JSON.parse(readFileSync(new URL('./demo-client-spec.json', import.meta.url), 'utf8'));

const saved = () => { try { return JSON.parse(getSetting('demo_client', 'null')); } catch { return null; } };

/** The demo client's workspace id, or null when there is none. */
export function demoWorkspaceId() {
  const d = saved();
  return d && getWorkspace(d.workspaceId) ? d.workspaceId : null;
}

/** True for the demo client's lead: it is never searched again, offered for launch or emailed. */
export const isDemoLead = (lead) => lead?.source === 'demo';

export function demoClientInfo() {
  const id = demoWorkspaceId();
  if (!id) return null;
  const a = db.prepare('SELECT email, last_login FROM client_accounts WHERE workspace_id = ?').get(id);
  return { workspaceId: id, email: a?.email || DEMO_LOGIN, lastLogin: a?.last_login || null, site: `/sites/${DEMO_SLUG}/` };
}

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

function seed(workspaceId, leadId, accountId) {
  // The website: approved (public under /sites/demo-kafejnica/) and at the Review stage, so the client can try the live studio.
  const spec = { ...SPEC, slug: DEMO_SLUG, builtAt: nowIso() };
  writeFile(join(SITES_DIR, DEMO_SLUG), 'index.html', renderCinematic(spec));
  const site = addOutput({ task_id: null, agent: 'Arturs', kind: 'site', title: 'Website for Demo Kafejnīca', body: JSON.stringify(spec, null, 2), path: `/sites/${DEMO_SLUG}/`, lead_id: leadId, client_slug: DEMO_SLUG, status: 'approved' });
  addOutput({ task_id: null, agent: 'Rita', kind: 'chatbot', title: 'Chatbot for Demo Kafejnīca', body: 'Answers opening hours, the menu, prices and booking questions; hands anything else to the café.', lead_id: leadId, client_slug: DEMO_SLUG, status: 'approved' });
  const plan = { summary: 'A one-page site with the menu first, a photo trail, online table booking and a chatbot.', order: ['story', 'signatures', 'menu', 'trail', 'reserve', 'social'], hidden: [], custom: [], questions: [] };
  db.prepare("UPDATE workspaces SET site_output_id = ?, status = 'Review', plan = ?, extra = ?, updated_at = ? WHERE id = ?")
    .run(site.id, JSON.stringify(plan), JSON.stringify({ slug: DEMO_SLUG, demoClient: true }), nowIso(), workspaceId);
  // The client's own side.
  saveClientProfile(accountId, { fullName: 'Anna Paraudziņa', role: 'Owner', contactEmail: 'anna@demo-kafejnica.example', phone: '+371 2000 0000', preferred: 'email', language: 'English', company: { legalName: 'Demo Kafejnīca SIA', regNumber: '40000000000', street: 'Parauga iela 7', city: 'Rīga', postcode: 'LV-1010', country: 'Latvia' } });
  choosePlan(workspaceId, 'pro');
  requestQuote(workspaceId, { needs: 'A second page for catering orders, in Latvian and English.', budget: '300-500 EUR', deadline: day(30) });
  say(workspaceId, 'Boss', 'Welcome! This is a demo client: everything here is made up, so try anything you like.', 'client');
  say(workspaceId, 'Client', 'Could the menu show prices in bold?', 'client');
  say(workspaceId, 'Arturs', 'Done: prices are bold now. Have a look at the website.', 'client');
  // A few bookings from made-up guests.
  const guests = [['Līga Paraudze', 3, day(2), '12:30', 'waiting'], ['Jānis Piemērs', 2, day(4), '09:00', 'confirmed'], ['Maria Example', 5, day(6), '13:00', 'waiting'], ['Pēteris Testa', 4, day(-3), '10:30', 'confirmed']];
  for (const [name, n, date, time, status] of guests) {
    const email = `${name.split(' ')[0].normalize('NFKD').replace(/[^A-Za-z]/g, '').toLowerCase()}@guest.example`;
    const tok = () => randomBytes(16).toString('hex');
    db.prepare(`INSERT INTO bookings(client_slug, name, contact, when_text, party_size, message, source, created_at, email, phone, date, time, guests, status, ref, token, guest_token, decided_at, decided_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(DEMO_SLUG, name, `${email} / +371 2000 0001`, `${date} ${time}`, String(n), n > 4 ? 'A table by the window, please.' : null, 'form', nowIso(), email, '+371 2000 0001', date, time, n, status, `DK-${randomBytes(3).toString('hex').toUpperCase()}`, tok(), tok(), status === 'confirmed' ? nowIso() : null, status === 'confirmed' ? 'restaurant' : null);
  }
}

/** Makes the demo client (or, if it exists, gives it a new password and two-step key). Shown once to the owner. */
export async function createDemoClient() {
  let workspaceId = demoWorkspaceId();
  let fresh = false;
  let leadId = null;
  if (!workspaceId) {
    const lead = upsertLead({ name: 'Demo Kafejnīca', category: 'cafe', address: 'Parauga iela 7, Rīga', city: 'Rīga', phone: '+371 2000 0000', email: 'hello@demo-kafejnica.example', source: 'demo', source_ref: 'demo:client', status: 'Won', missing: 'A made-up business for trying the client side.' }).lead;
    db.prepare("UPDATE leads SET status = 'Won', need = 'Demo client', updated_at = ? WHERE id = ?").run(nowIso(), lead.id);
    leadId = lead.id;
    workspaceId = ensureWorkspace(lead.id).id;
    fresh = true;
  }
  const creds = createClientLogin(workspaceId, DEMO_LOGIN);
  const account = db.prepare('SELECT id FROM client_accounts WHERE workspace_id = ?').get(workspaceId);
  if (fresh) {
    seed(workspaceId, leadId, account.id);
    setSetting('demo_client', JSON.stringify({ workspaceId, created_at: nowIso() }));
  }
  const mfa = await forceMfa(account.id, creds.email);
  return { email: creds.email, password: creds.password, mfa, address: '/client', site: `/sites/${DEMO_SLUG}/`, workspaceId };
}
