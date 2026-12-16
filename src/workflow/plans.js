// Plans and payment (a first version without a payment provider; Stripe or Wise come later).
// In their workspace a client sees the three subscriptions and the one-time project, chooses a plan or asks for a
// quote; the Boss confirms the plan, writes quotes, and marks a plan active once it is paid. No money moves here.

import { db, nowIso } from '../db/index.js';
import { getWorkspace, say } from './workspaces.js';

export class PlanError extends Error {}

export const PLANS = {
  starter: { name: 'Starter', price: 10.99, blurb: 'A beautiful one-page site to get you found.', features: ['One-page landing page', 'Hosting with HTTPS and a monthly check', 'Your workspace: change your menu, photos, words and details', 'Arturs makes 3 live changes a month'] },
  pro: { name: 'Pro', price: 24.99, blurb: 'Your full website, with online bookings.', popular: true, features: ['Full animated website', 'Everything in Starter', 'Online bookings you confirm by email', 'Chat assistant for your guests', 'QR menu', 'Arturs makes 15 live changes a month'] },
  business: { name: 'Business', price: 59.99, blurb: 'Everything, with ordering and a monthly report.', features: ['Everything in Pro', 'QR menu with ordering', 'Live changes by Arturs without a monthly limit (fair use)', 'A monthly report on your visitors and bookings', 'Priority help from the team'] },
};
const STATUS = { requested: 'Requested', active: 'Active', cancelled: 'Cancelled' };
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function extraOf(id) {
  const w = getWorkspace(id);
  if (!w) throw new PlanError('Workspace not found.');
  return w;
}
function save(id, patch) {
  const w = extraOf(id);
  db.prepare('UPDATE workspaces SET extra = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...w.extra, ...patch }), nowIso(), id);
}

/** What the Plans tab and the Boss see: the plans, the current one, and the quotes. */
export function plansOf(id) {
  const w = extraOf(id);
  return { plans: PLANS, current: w.extra.plan || null, quotes: (w.extra.quotes || []).slice().reverse(), statuses: STATUS };
}

/** The client chooses a subscription. It waits for the team to confirm (and, later, for payment). */
export function choosePlan(id, planId) {
  const p = PLANS[planId];
  if (!p) throw new PlanError('Choose Starter, Pro or Business.');
  const cur = extraOf(id).extra.plan;
  if (cur?.id === planId && cur.status !== 'cancelled') return plansOf(id);
  save(id, { plan: { id: planId, status: 'requested', since: nowIso(), previous: cur?.status === 'active' ? cur.id : null } });
  say(id, 'Client', `Chose the ${p.name} plan (€${p.price.toFixed(2)} a month).`, 'client');
  say(id, 'Janis', `The client chose ${p.name}. Confirm it and mark it active once it is paid.`);
  return plansOf(id);
}

/** The client asks for a one-time project: what they need, their budget and when. */
export function requestQuote(id, { needs, budget, deadline } = {}) {
  const n = clip(needs, 2000);
  if (n.length < 10) throw new PlanError('Tell us a little more about what you need.');
  const w = extraOf(id);
  const quotes = w.extra.quotes || [];
  if (quotes.filter((q) => q.status === 'requested').length >= 3) throw new PlanError('You have three requests waiting already. We answer them first.');
  const q = { id: Date.now(), needs: n, budget: clip(budget, 60), deadline: clip(deadline, 60), status: 'requested', at: nowIso() };
  save(id, { quotes: [...quotes, q] });
  say(id, 'Client', `Asked for a quote for a one-time project: ${n.slice(0, 160)}${n.length > 160 ? '…' : ''}`, 'client');
  return plansOf(id);
}

/** The client accepts or declines a quote the team wrote. */
export function answerQuote(id, quoteId, accept) {
  const w = extraOf(id);
  const quotes = (w.extra.quotes || []).map((q) => ({ ...q }));
  const q = quotes.find((x) => x.id === Number(quoteId));
  if (!q) throw new PlanError('Quote not found.');
  if (q.status !== 'quoted') throw new PlanError('This quote is not waiting for an answer.');
  q.status = accept ? 'accepted' : 'declined';
  q.answeredAt = nowIso();
  save(id, { quotes });
  say(id, 'Client', `${accept ? 'Accepted' : 'Declined'} the quote of €${q.price.toFixed(2)}.`, 'client');
  return plansOf(id);
}

// ---------- the Boss ----------
/** The Boss sets a plan's status (active once paid, cancelled), or puts the client on a plan. */
export function setPlan(id, { planId, status }) {
  const cur = extraOf(id).extra.plan;
  const pid = planId || cur?.id;
  if (!PLANS[pid]) throw new PlanError('Choose Starter, Pro or Business.');
  if (!STATUS[status]) throw new PlanError('Choose requested, active or cancelled.');
  save(id, { plan: { id: pid, status, since: nowIso() } });
  say(id, 'Boss', status === 'active' ? `Your ${PLANS[pid].name} plan is active. Thank you!` : status === 'cancelled' ? `Your ${PLANS[pid].name} plan is cancelled.` : `We have noted the ${PLANS[pid].name} plan for you.`, 'client');
  return plansOf(id);
}

/** The Boss writes the price and what is included for a requested project. */
export function writeQuote(id, quoteId, { price, description } = {}) {
  const amount = Math.round(Number(String(price ?? '').replace(',', '.')) * 100) / 100;
  if (!(amount > 0 && amount < 100000)) throw new PlanError('Write the price in euros, for example 450.');
  const d = clip(description, 1500);
  if (d.length < 10) throw new PlanError('Say what the price includes.');
  const w = extraOf(id);
  const quotes = (w.extra.quotes || []).map((q) => ({ ...q }));
  const q = quotes.find((x) => x.id === Number(quoteId));
  if (!q) throw new PlanError('Quote not found.');
  if (!['requested', 'quoted'].includes(q.status)) throw new PlanError(`This quote is already ${q.status}.`);
  Object.assign(q, { price: amount, description: d, status: 'quoted', quotedAt: nowIso() });
  save(id, { quotes });
  say(id, 'Boss', `Your quote is ready: €${amount.toFixed(2)}. Have a look under Plans and payment.`, 'client');
  return plansOf(id);
}
