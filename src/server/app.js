// HTTP server: Boss Command Center (login, API, dashboard), client demo sites and their public endpoints.
import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { demoGuard, withoutOldGuard } from '../employees/watermark.js';
import { FreshError, freshPreview, rewriteLedger, startFresh } from '../workflow/fresh.js';
import { ResetError, resetPreview, resetWorkspace } from '../workflow/reset.js';
import { draftFinishedMessage } from '../workflow/finished.js';
import { join, resolve } from 'node:path';
import { EMPLOYEES, findEmployee } from '../config/employees.js';
import { db } from '../db/index.js';
import { addBooking, editOutput, getChatHistory, getOutput, getLead, listBookings, listLeads, listOutputs, updateLead } from '../db/records.js';
import { TaskError, countByStatus, createTask, editTask, getTask, getTaskEvents, listTasks, setStatus } from '../workflow/tasks.js';
import { runningTasks } from '../workflow/worker.js';
import { ApprovalError, decide } from '../workflow/approvals.js';
import { MailError, SENDABLE, mailStatus, collectReplies, recipientFor, refreshMailStatus, sendOutput } from '../workflow/mailbox.js';
import { packageReport, startPackages } from '../workflow/packages.js';
import { createProject, listProjects, logProject, projectDetail } from '../workflow/projects.js';
import { WebsiteError, dropDemos, editWebsite, listWebsites, putOnline, rebuildWebsite, takeOffline } from '../workflow/websites.js';
import { mailbook } from '../workflow/mailbook.js';
import { MAIL_TAB, PROJECTS_TAB, SITES_TAB, syncTabs, tabsProblem } from '../ledger/tabs.js';
import { LEDGER_TAB } from '../ledger/schema.js';
import { agencyReport, reportCsv, rangeFor } from '../reports/agency.js';
import { buildBriefFromDb, emailConfigured, sendDailyBrief } from '../reports/brief-service.js';
import { chat } from '../chat/assistant.js';
import { answerVisitor, loadKnowledge } from '../chat/visitor.js';
import { aiAvailable, aiProblem, MODEL, PROVIDER } from '../ai/index.js';
import { ledgerStatus } from '../ledger/sync.js';
import { checkCredentials, clearClientCookie, clearCookie, clientSession, issueClientCookie, issueCookie, loginAllowed, loginFailed, rateLimit, requireBoss, sessionUser } from './auth.js';
import { ClientError, checkClient, clientAddPhoto, clientProfile, saveClientProfile, clientApprove, clientContent, clientLive, clientLiveChange, clientRemovePhoto, clientSaveMenu, clientSaveTexts, clientUpdateDetails, clientDraftFile, clientMessage, clientProject, clientLoginInfo, createClientLogin, emailClientLogin, setClientEmail, setClientLogin, suggestedLoginEmail } from '../workflow/clients.js';
import { getSetting, setSetting } from '../db/index.js';
import { FILES_DIR, SITES_DIR } from '../employees/common.js';
import { kitFor } from '../employees/kit.js';
import { GROUPS, GROUP_OF, VIDEOS, addPhoto, addedPhotos, hideLibraryPhoto, libraryGroup, mediaByToken, mediaFile, mediaSrc, removePhoto } from '../photos/library.js';
import { getDetails, saveDetails } from '../employees/sitebuild.js';
import QRCode from 'qrcode';
import { WorkspaceError, approveBuild, ensureWorkspace, finalTouch, getWorkspace, listOrders, listWorkspaces, placeOrder, proposePlan, publishWorkspace, say, setOrderStatus, updateWorkspace } from '../workflow/workspaces.js';

const PUBLIC_DIR = resolve('public');
export const LEAD_STATUSES = ['New', 'Preparing', 'Draft ready', 'Approved to send', 'Contacted', 'Replied', 'Interested', 'Follow up later', 'Not interested', 'No need found', 'Do not contact', 'Dismissed', 'Won'];

function withRecipient(o) {
  if (!SENDABLE.includes(o.kind)) return o;
  const { to, why } = recipientFor(o);
  return { ...o, send_to: to, send_problem: why };
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Only a tunnel on this PC may tell us the visitor's real address and protocol.
  // On Render there is exactly one proxy in front (TRUST_PROXY=1).
  app.set('trust proxy', process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : 'loopback');
  app.use('/api/photos', express.json({ limit: '4mb' }));
  app.use('/api/client/photos', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '200kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Robots-Tag', 'noindex');
    next();
  });

  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      const status = err instanceof TaskError || err instanceof ApprovalError || err instanceof MailError || err instanceof WebsiteError || err instanceof WorkspaceError || err instanceof ClientError ? 400 : 500;
      if (status === 500) console.error(err);
      res.status(status).json({ error: err.message });
    }
  };

  // ---------- public ----------
  app.get('/', (req, res) => res.redirect(sessionUser(req) ? '/app' : '/login'));
  app.get('/login', (req, res) => res.sendFile(join(PUBLIC_DIR, 'login.html')));
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.post('/api/login', (req, res) => {
    if (!loginAllowed(req.ip)) return res.status(429).json({ error: 'Too many attempts. Wait 10 minutes.' });
    const { username, password } = req.body || {};
    if (!checkCredentials(String(username || ''), String(password || ''))) {
      loginFailed(req.ip);
      return res.status(401).json({ error: 'Wrong username or password' });
    }
    issueCookie(res, username, req.secure);
    res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => {
    clearCookie(res);
    res.json({ ok: true });
  });

  // The cinematic template's shared files (styles, animations, booking form, chatbot).
  // A copy of a site put up on another website cannot borrow these files (its pages would be sent from elsewhere).
  app.use('/tpl/cinematic', (req, res, next) => {
    let from = null;
    try { from = req.get('referer') ? new URL(req.get('referer')).host : null; } catch { /* no usable address */ }
    if (from && from !== req.get('host')) return res.status(403).send('These files belong to OpenSign AI.');
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  }, express.static(resolve('templates/cinematic'), { maxAge: '1h', index: false, dotfiles: 'deny', extensions: false, setHeaders: (res, p) => { if (/\.(md|html)$/.test(p)) res.statusCode = 404; } }));
  // Photos: public at their long random address (sites show them); by number only for the signed-in Boss.
  app.get('/media/:id', (req, res) => {
    const key = req.params.id;
    const m = /^\d+$/.test(key) ? (sessionUser(req) ? mediaFile(Number(key)) : null) : mediaByToken(key);
    if (!m) return res.status(404).send('Not found');
    if (m.url) return res.redirect(m.url);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type(m.mime).send(Buffer.from(m.data, 'base64'));
  });

  // A demo page with the agency's corner watermark added if it has none yet (an older full-page one is swapped); false for any other page.
  function sendDemo(file, req, res) {
    if (!existsSync(file)) return false;
    const html = withoutOldGuard(readFileSync(file, 'utf8'));
    if (!/name="robots" content="noindex/.test(html) || html.includes('class="os-wm"')) return false;
    const business = (/<title>([^<·]*)/.exec(html)?.[1] || '').trim().replace(/&amp;/g, '&');
    const guard = demoGuard({ host: req.hostname, business });
    const end = html.lastIndexOf('</body>');
    res.type('html').send(end < 0 ? html + guard : `${html.slice(0, end)}${guard}\n${html.slice(end)}`);
    return true;
  }

  // Client demo sites, the chat widget, and their public endpoints.
  // Pages are written by the AI model, so they run sandboxed (no access to the Boss's session),
  // and only approved ones are public; drafts are for the signed-in Boss.
  app.use('/sites', (req, res, next) => {
    const slug = req.path.split('/')[1] || '';
    if (!/^[a-z0-9-]+$/.test(slug) || /\.json$/i.test(req.path)) return res.status(404).send('Not found');
    const approved = db.prepare("SELECT 1 FROM outputs WHERE kind = 'site' AND client_slug = ? AND status IN ('approved','published') LIMIT 1").get(slug);
    if ((!approved || /\/draft-[^/]*\.html$/i.test(decodeURIComponent(req.path))) && !sessionUser(req)) return res.status(404).send('Not found');
    res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-popups');
    // Demo pages (they carry noindex) made before the watermark existed get it as they are sent.
    const rel = decodeURIComponent(req.path).replace(/\/$/, '/index.html');
    if (/^\/[a-z0-9-]+\/[a-z0-9.-]*\.html$/i.test(rel) && sendDemo(join(SITES_DIR, rel), req, res)) return;
    next();
  }, express.static(resolve(SITES_DIR), { index: 'index.html', dotfiles: 'deny' }));
  // Sandboxed pages have no origin of their own, so the public endpoints must allow any origin (no cookies involved).
  app.use(['/api/public', '/widget'], (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.post('/api/public/booking/:slug', rateLimit('booking', 10, 600000));
  app.post('/api/public/order/:slug', rateLimit('order', 15, 600000));
  app.post('/api/public/order/:slug', wrap((req, res) => {
    if (!/^[a-z0-9-]+$/.test(req.params.slug)) return res.status(404).json({ error: 'Unknown menu' });
    res.json(placeOrder(req.params.slug, req.body || {}));
  }));
  app.post('/api/public/chat/:slug', rateLimit('chat', 20, 600000));
  app.get('/widget/chatbot.js', (req, res) => res.sendFile(join(PUBLIC_DIR, 'widget', 'chatbot.js')));
  app.post('/api/public/booking/:slug', wrap((req, res) => {
    const slug = req.params.slug;
    if (!/^[a-z0-9-]+$/.test(slug) || !existsSync(join(SITES_DIR, slug))) return res.status(404).json({ error: 'Unknown site' });
    const b = req.body || {};
    if (!b.name || !b.contact) return res.status(400).json({ error: 'Name and contact are required' });
    const clip = (v) => (v == null ? null : String(v).slice(0, 300));
    addBooking({ client_slug: slug, name: clip(b.name), contact: clip(b.contact), when_text: clip(b.when), party_size: clip(b.party_size), message: clip(b.message), source: 'form' });
    res.json({ ok: true });
  }));
  app.get('/api/public/chat/:slug', (req, res) => {
    const kb = loadKnowledge(req.params.slug);
    if (!kb) return res.status(404).json({ error: 'No chatbot' });
    res.json({ business_name: kb.business_name, greeting: kb.greeting });
  });
  app.post('/api/public/chat/:slug', wrap(async (req, res) => {
    const { message, history } = req.body || {};
    if (!message || String(message).length > 1000) return res.status(400).json({ error: 'Message required (max 1000 characters)' });
    if (!aiAvailable()) return res.status(503).json({ error: 'Chatbot is offline' });
    const hist = Array.isArray(history) ? history.slice(-10).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 1000) })) : [];
    const out = await answerVisitor(req.params.slug, hist, String(message));
    res.json({ reply: out.reply, booked: Boolean(out.booking) });
  }));

  // ---------- Boss only ----------
  // ---------- a client's own login: their project only ----------
  app.get('/client', (req, res) => res.sendFile(join(PUBLIC_DIR, clientSession(req) ? 'client.html' : 'client-login.html')));
  app.post('/api/client/login', (req, res) => {
    if (!loginAllowed(req.ip)) return res.status(429).json({ error: 'Too many attempts. Wait 10 minutes.' });
    const a = checkClient(String(req.body?.email || req.body?.username || ''), String(req.body?.password || ''));
    if (!a) {
      loginFailed(req.ip);
      return res.status(401).json({ error: 'Wrong email or password' });
    }
    issueClientCookie(res, a.id, req.secure);
    res.json({ ok: true });
  });
  app.post('/api/client/logout', (req, res) => { clearClientCookie(res); res.json({ ok: true }); });
  const asClient = (fn) => wrap(async (req, res) => {
    const id = clientSession(req);
    if (!id) return res.status(401).json({ error: 'Please sign in.' });
    await fn(id, req, res);
  });
  app.get('/api/client/project', asClient((id, req, res) => res.json(clientProject(id))));
  app.post('/api/client/message', rateLimit('client-msg', 20, 600000));
  app.post('/api/client/message', asClient((id, req, res) => res.json(clientMessage(id, req.body || {}))));
  app.post('/api/client/approve', asClient((id, req, res) => res.json(clientApprove(id))));
  app.get('/api/client/live', asClient((id, req, res) => res.json(clientLive(id))));
  app.post('/api/client/live', rateLimit('client-live', 10, 600000));
  app.post('/api/client/live', asClient((id, req, res) => res.json(clientLiveChange(id, req.body?.text))));
  // Their "My business" dashboard: name and words, menu, photos.
  app.get('/api/client/profile', asClient((id, req, res) => res.json(clientProfile(id))));
  app.post('/api/client/profile', rateLimit('client-profile', 20, 600000));
  app.post('/api/client/profile', asClient((id, req, res) => res.json(saveClientProfile(id, req.body || {}))));
  app.get('/api/client/content', asClient((id, req, res) => res.json(clientContent(id))));
  app.post('/api/client/texts', rateLimit('client-texts', 30, 600000));
  app.post('/api/client/texts', asClient((id, req, res) => res.json(clientSaveTexts(id, req.body || {}))));
  app.post('/api/client/menu', rateLimit('client-menu', 30, 600000));
  app.post('/api/client/menu', asClient((id, req, res) => res.json(clientSaveMenu(id, req.body?.menu))));
  app.post('/api/client/photos', rateLimit('client-photos', 40, 600000));
  app.post('/api/client/photos', asClient((id, req, res) => res.json(clientAddPhoto(id, req.body || {}))));
  app.post('/api/client/photos/:pid/remove', asClient((id, req, res) => res.json(clientRemovePhoto(id, req.params.pid))));
  app.post('/api/client/details', rateLimit('client-details', 20, 600000));
  app.post('/api/client/details', asClient((id, req, res) => res.json(clientUpdateDetails(id, req.body || {}))));
  // Their drafts, watermarked like every demo, sandboxed like every site page.
  app.get('/client/preview/:which', (req, res) => {
    const id = clientSession(req);
    const file = id ? clientDraftFile(id, req.params.which) : null;
    if (!file || !existsSync(file)) return res.status(404).send('Not found');
    // Shown inside the client's own page (the live studio), and nowhere else.
    res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-popups; frame-ancestors 'self'");
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cache-Control', 'no-store');
    // The data folder may be given as a relative path (./data on Render); sendFile needs a full one.
    if (!sendDemo(file, req, res)) res.sendFile(resolve(file));
  });

  app.use(['/app', '/files', '/api'], requireBoss);
  app.get('/app', (req, res) => res.sendFile(join(PUBLIC_DIR, 'app.html')));
  app.use('/files', (req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'self' 'unsafe-inline' data:; script-src 'none'");
    next();
  }, express.static(resolve(FILES_DIR), { dotfiles: 'deny' }));
  app.use('/assets', express.static(PUBLIC_DIR));
  app.get('/vendor/chart.js', (req, res) => res.sendFile(resolve('node_modules/chart.js/dist/chart.umd.min.js')));

  app.get('/api/system', wrap(async (req, res) => {
    res.json({
      ai: { available: aiAvailable(), model: MODEL, provider: PROVIDER, problem: aiProblem() },
      ledger: await ledgerStatus(),
      email: { configured: emailConfigured(), lastBriefDay: getSetting('last_brief_day') },
      mail: mailStatus(),
      briefTime: process.env.BRIEF_TIME || '08:00',
      timezone: process.env.AGENCY_TIMEZONE || 'Europe/Riga',
    });
  }));

  app.get('/api/employees', wrap((req, res) => {
    const running = runningTasks();
    const { since, until } = rangeFor('day');
    res.json(
      EMPLOYEES.map((e) => {
        const currentId = running[e.name];
        const current = currentId ? getTask(currentId) : db.prepare("SELECT * FROM tasks WHERE agent = ? AND status = 'In Progress' ORDER BY id DESC LIMIT 1").get(e.name);
        const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM tasks WHERE agent = ? GROUP BY status').all(e.name).map((r) => [r.status, r.n]));
        return {
          ...e,
          installedKit: (({ slug, version, installedOn } = {}) => (slug ? { slug, version, installedOn } : null))(kitFor(e.id) ?? undefined),
          status: current ? 'active' : 'idle',
          currentTask: current ? { task_id: current.task_id, title: current.title } : null,
          todayCompleted: db.prepare("SELECT COUNT(*) n FROM tasks WHERE agent = ? AND status = 'Completed' AND completed_at >= ? AND completed_at < ?").get(e.name, since, until).n,
          todayOutputs: db.prepare('SELECT COUNT(*) n FROM outputs WHERE agent = ? AND created_at >= ? AND created_at < ?').get(e.name, since, until).n,
          queued: counts.Queued ?? 0,
          blocked: counts.Blocked ?? 0,
        };
      }),
    );
  }));

  app.get('/api/tasks', wrap((req, res) => {
    const q = req.query;
    let since;
    let until;
    if (q.date) {
      const r = rangeFor('day', new Date(`${q.date}T12:00:00Z`));
      since = r.since;
      until = r.until;
    }
    res.json({ tasks: listTasks({ agent: q.agent, status: q.status, priority: q.priority, q: q.q, parent: q.parent, since, until, limit: q.limit }), counts: countByStatus() });
  }));
  app.post('/api/tasks', wrap((req, res) => {
    const b = req.body || {};
    res.status(201).json(createTask({ title: b.title, description: b.description, agent: b.agent, priority: b.priority, deadline: b.deadline, assignedBy: 'Boss' }));
  }));
  app.get('/api/tasks/:id', wrap((req, res) => {
    const t = getTask(req.params.id);
    if (!t) return res.status(404).json({ error: 'Not found' });
    res.json({ task: t, events: getTaskEvents(t.task_id), outputs: listOutputs({ task_id: t.task_id }), children: listTasks({ parent: t.task_id }) });
  }));
  app.patch('/api/tasks/:id', wrap((req, res) => res.json(editTask(req.params.id, req.body || {}, 'Boss'))));
  app.post('/api/tasks/:id/status', wrap((req, res) => {
    const { status, reason } = req.body || {};
    res.json(setStatus(req.params.id, status, { actor: 'Boss', blockedReason: reason, note: reason || 'Changed by the Boss' }));
  }));
  app.post('/api/tasks/:id/retry', wrap((req, res) => res.json(setStatus(req.params.id, 'Queued', { actor: 'Boss', note: 'Retry' }))));

  app.get('/api/leads', wrap((req, res) => res.json(listLeads({ status: req.query.status, q: req.query.q, limit: Number(req.query.limit) || 2000 }).filter((l) => !req.query.task || l.found_by_task === req.query.task))));
  app.patch('/api/leads/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    if (!getLead(id)) return res.status(404).json({ error: 'Not found' });
    const { status, notes } = req.body || {};
    if (status !== undefined && !LEAD_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status' });
    if (status === 'Do not contact' || status === 'Not interested') dropDemos(id);
    res.json(updateLead(id, { ...(status !== undefined ? { status } : {}), ...(notes !== undefined ? { notes: String(notes).slice(0, 1000) } : {}) }));
  }));

  app.get('/api/outputs', wrap((req, res) => res.json(listOutputs({ kind: req.query.kind, status: req.query.status, agent: req.query.agent, task_id: req.query.task }).map(withRecipient))));
  // The Boss edits a message before it goes out.
  app.patch('/api/outputs/:id', wrap((req, res) => {
    const o = getOutput(Number(req.params.id));
    if (!o) return res.status(404).json({ error: 'Not found' });
    if (![...SENDABLE, 'message', 'post'].includes(o.kind)) return res.status(400).json({ error: 'Only messages and posts can be edited here' });
    if (!['draft', 'approved'].includes(o.status)) return res.status(400).json({ error: 'It was already sent' });
    const body = String(req.body?.body ?? '').replace(/\r\n/g, '\n').trim().slice(0, 8000);
    if (!body) return res.status(400).json({ error: 'The text is empty' });
    res.json(withRecipient(editOutput(o.id, { body })));
  }));

  // Everything prepared for found businesses.
  app.get('/api/packages', wrap((req, res) => {
    const leadIds = String(req.query.leads || '').split(',').map(Number).filter(Boolean).slice(0, 200);
    const items = packageReport({ taskId: req.query.task || null, leadIds, projectId: Number(req.query.project) || null });
    res.json({
      task: req.query.task ? getTask(req.query.task) : null,
      work: req.query.task ? listTasks({ parent: req.query.task }) : [],
      items: items.map((i) => ({ ...i, email: i.email && withRecipient(i.email) })),
    });
  }));
  app.post('/api/packages', wrap((req, res) => {
    const leads = (Array.isArray(req.body?.leads) ? req.body.leads : []).map((id) => getLead(Number(id))).filter(Boolean);
    if (!leads.length) return res.status(400).json({ error: 'Choose at least one lead' });
    if (!leads.some((l) => !db.prepare("SELECT 1 FROM outputs WHERE lead_id = ? AND kind IN ('outreach','message','site') AND status != 'rejected'").get(l.id))) return res.status(400).json({ error: 'It already has its emails and demo website' });
    const p = createProject({ title: `Prepare ${leads.map((l) => l.name).join(', ').slice(0, 200)}` });
    logProject(p.id, 'Mara', 'Opened this project from the Leads list.');
    const tasks = startPackages(leads, { assignedBy: 'Boss', projectId: p.id });
    if (!tasks.length) return res.status(400).json({ error: 'It already has its emails and demo website' });
    logProject(p.id, 'Mara', `Gave the work to ${tasks.map((t) => `${t.agent} (${t.task_id})`).join(', ')}.`);
    res.status(201).json({ tasks, project: p.id });
  }));
  app.post('/api/packages/:lead/approve', wrap((req, res) => {
    const [p] = packageReport({ leadIds: [Number(req.params.lead)] });
    if (!p) return res.status(404).json({ error: 'Not found' });
    const done = [];
    for (const o of [p.site, p.email, p.message, p.followup]) if (o?.status === 'draft') { decide(o.id, 'approve'); done.push(o.kind); }
    res.json({ approved: done });
  }));

  app.get('/api/projects', wrap((req, res) => res.json(listProjects())));
  app.get('/api/projects/:id', wrap((req, res) => {
    const d = projectDetail(Number(req.params.id));
    if (!d) return res.status(404).json({ error: 'Not found' });
    res.json(d);
  }));

  // Photos: the library per kind of business, and the ones the Boss added.
  app.get('/api/photos', wrap((req, res) => {
    const group = GROUPS.includes(req.query.group) ? req.query.group : null;
    const leadId = Number(req.query.lead) || null;
    res.json({
      groups: GROUPS,
      groupOf: GROUP_OF,
      library: group ? libraryGroup(group) : null,
      videos: VIDEOS.filter((v) => !group || v.group === group || (group === 'restaurant' && ['restaurant', 'pasta', 'pizza', 'burger', 'asian', 'kebab'].includes(v.group)) || (group === 'fastfood' && ['pizza', 'burger', 'kebab'].includes(v.group))),
      added: leadId ? addedPhotos({ leadId }) : group ? addedPhotos({ group }) : db.prepare("SELECT m.id, m.token, m.role, m.alt, m.source, m.licence, m.lead_id, m.group_key, m.url, m.created_at, l.name AS lead_name FROM media m LEFT JOIN leads l ON l.id = m.lead_id WHERE m.kind = 'photo' ORDER BY m.id DESC LIMIT 300").all().map((r) => ({ ...r, src: mediaSrc(r) })),
    });
  }));
  app.post('/api/photos', wrap((req, res) => {
    const b = req.body || {};
    const leadId = Number(b.leadId) || null;
    if (leadId && !getLead(leadId)) return res.status(400).json({ error: 'Unknown business' });
    if (!leadId && !GROUPS.includes(b.group)) return res.status(400).json({ error: 'Choose a business or a kind of business' });
    try { res.status(201).json({ id: addPhoto({ ...b, leadId, group: leadId ? null : b.group }) }); } catch (err) { res.status(400).json({ error: err.message }); }
  }));
  app.delete('/api/photos/:id', wrap((req, res) => res.json({ removed: removePhoto(Number(req.params.id)) })));
  app.post('/api/photos/library/:id', wrap((req, res) => res.json({ changed: hideLibraryPhoto(String(req.params.id).replace(/[^0-9a-z-]/g, ''), Boolean(req.body?.hide)) })));

  // What the Boss knows about a business, for the agents to use.
  app.get('/api/leads/:id/details', wrap((req, res) => {
    const l = getLead(Number(req.params.id));
    if (!l) return res.status(404).json({ error: 'Not found' });
    res.json({ lead: l, details: getDetails(l.id), photos: addedPhotos({ leadId: l.id }) });
  }));
  app.put('/api/leads/:id/details', wrap((req, res) => {
    const l = getLead(Number(req.params.id));
    if (!l) return res.status(404).json({ error: 'Not found' });
    try { res.json(saveDetails(l.id, req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); }
  }));

  // Workspaces: the client's own project, built only after the Boss approves.
  app.get('/api/workspaces', wrap((req, res) => res.json(listWorkspaces())));
  app.post('/api/workspaces', wrap((req, res) => res.status(201).json(ensureWorkspace(Number(req.body?.leadId)))));
  app.get('/api/workspaces/:id', wrap((req, res) => {
    const w = getWorkspace(Number(req.params.id));
    if (!w) return res.status(404).json({ error: 'Not found' });
    res.json(w);
  }));
  app.put('/api/workspaces/:id', wrap((req, res) => res.json(updateWorkspace(Number(req.params.id), req.body || {}))));
  // Reset a workspace after a test: see what goes, then clear it (only with the word RESET).
  app.get('/api/workspaces/:id/reset', wrap((req, res) => { try { res.json(resetPreview(Number(req.params.id))); } catch (err) { if (err instanceof ResetError) return res.status(400).json({ error: err.message }); throw err; } }));
  app.post('/api/workspaces/:id/reset', wrap((req, res) => { try { res.json(resetWorkspace(Number(req.params.id), { confirm: String(req.body?.confirm || '') })); } catch (err) { if (err instanceof ResetError) return res.status(400).json({ error: err.message }); throw err; } }));
  app.get('/api/workspaces/:id/client-login', wrap((req, res) => res.json({ login: clientLoginInfo(Number(req.params.id)), suggestedEmail: suggestedLoginEmail(Number(req.params.id)) })));
  // Makes the login (or a new password) and, unless told not to, emails it to the client straight away.
  app.post('/api/workspaces/:id/client-login', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const made = createClientLogin(id, req.body?.email);
    if (req.body?.send === false) return res.json(made);
    try { res.json({ ...made, emailed: await emailClientLogin(id, made) }); } catch (err) { res.json({ ...made, emailError: err.message }); }
  }));
  app.put('/api/workspaces/:id/client-login', wrap((req, res) => {
    const id = Number(req.params.id);
    if (typeof req.body?.email === 'string') return res.json(setClientEmail(id, req.body.email));
    res.json(setClientLogin(id, Boolean(req.body?.on)));
  }));
  app.post('/api/workspaces/:id/message', wrap((req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Write something first' });
    say(Number(req.params.id), 'Boss', text, req.body?.toClient ? 'client' : 'team');
    res.json(getWorkspace(Number(req.params.id)));
  }));
  app.post('/api/workspaces/:id/plan', wrap(async (req, res) => res.json(await proposePlan(Number(req.params.id)))));
  app.post('/api/workspaces/:id/approve', wrap((req, res) => res.json(approveBuild(Number(req.params.id)))));
  app.post('/api/workspaces/:id/final', wrap((req, res) => res.json(finalTouch(Number(req.params.id)))));
  // Publishing also writes the "your website is finished" email, which waits in Approvals.
  app.post('/api/workspaces/:id/publish', wrap((req, res) => {
    const w = publishWorkspace(Number(req.params.id));
    const mail = draftFinishedMessage(w.id);
    if (mail) say(w.id, 'Janis', 'I wrote the "your website is finished" email. It waits in Approvals for you.');
    res.json(w);
  }));
  // The QR code for the client's menu (a table number makes a code for that table).
  app.get('/api/workspaces/:id/qr.svg', wrap(async (req, res) => {
    const w = getWorkspace(Number(req.params.id));
    if (!w?.extra?.slug) return res.status(404).json({ error: 'Build it first' });
    const t = String(req.query.t || '').replace(/\D/g, '').slice(0, 4);
    const url = `${(process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '')}/sites/${w.extra.slug}/menu.html${t ? `?t=${t}` : ''}`;
    res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } }));
  }));
  app.get('/api/orders', wrap((req, res) => res.json(listOrders(req.query.site))));
  app.post('/api/orders/:id/status', wrap((req, res) => res.json(setOrderStatus(Number(req.params.id), req.body?.status))));

  app.get('/api/websites', wrap((req, res) => res.json(listWebsites())));
  app.put('/api/websites/:id', wrap((req, res) => res.json(editWebsite(Number(req.params.id), req.body || {}))));
  app.post('/api/websites/:id/:action', wrap(async (req, res) => {
    const o = getOutput(Number(req.params.id));
    if (!o || o.kind !== 'site') return res.status(404).json({ error: 'Not found' });
    if (req.params.action === 'offline') return res.json({ changed: takeOffline(o.client_slug) });
    if (req.params.action === 'online') return res.json(putOnline(o.id));
    if (req.params.action === 'rebuild') return res.json(await rebuildWebsite(o.id, req.body || {}));
    return res.status(404).json({ error: 'Not found' });
  }));

  app.get('/api/mail', wrap((req, res) => res.json({ mail: mailbook(), status: mailStatus() })));
  app.post('/api/mail/check', wrap(async (req, res) => {
    if (!mailStatus().configured) return res.status(400).json({ error: 'Email is not set up here.' });
    await refreshMailStatus();
    try { res.json({ new: await collectReplies() }); } catch (err) { res.status(502).json({ error: `Could not read replies: ${err.message}` }); }
  }));

  // The Google Sheet, read live.
  app.get('/api/sheet/:tab', wrap(async (req, res) => {
    const title = { ledger: LEDGER_TAB, projects: PROJECTS_TAB, mail: MAIL_TAB, websites: SITES_TAB }[req.params.tab];
    const sheets = await import('../bridges/sheets.js');
    if (!title) return res.status(404).json({ error: 'Not found' });
    if (!sheets.sheetsConfigured()) return res.status(400).json({ error: 'The Google Sheet is not linked here.' });
    await syncTabs();
    try { res.json({ title, problem: tabsProblem(), ...(await sheets.readTab(title)) }); } catch (err) { res.status(502).json({ error: `Google Sheets: ${err.message}` }); }
  }));
  app.post('/api/outputs/:id/send', wrap(async (req, res) => {
    const r = await sendOutput(Number(req.params.id));
    refreshMailStatus().catch(() => {});
    res.json(r);
  }));
  app.post('/api/outputs/:id/decide', wrap((req, res) => {
    const { action, comment } = req.body || {};
    res.json(decide(Number(req.params.id), action, comment));
  }));

  app.get('/api/bookings', wrap((req, res) => res.json(listBookings(req.query.site))));

  app.get('/api/reports', wrap((req, res) => res.json(agencyReport(req.query.period === 'week' ? 'week' : 'day'))));
  app.get('/api/reports/export.csv', wrap((req, res) => {
    const rep = agencyReport(req.query.period === 'week' ? 'week' : 'day');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="opensign-report-${rep.period}-${rep.label.replace(/\s+/g, '_')}.csv"`);
    res.send('﻿' + reportCsv(rep));
  }));

  app.get('/api/brief/preview', wrap((req, res) => res.type('html').send(buildBriefFromDb().html)));
  app.post('/api/brief/send', wrap(async (req, res) => res.json(await sendDailyBrief({ actor: 'Boss' }))));

  app.get('/api/chat/:thread', wrap((req, res) => {
    const t = req.params.thread;
    if (t !== 'mara' && !findEmployee(t)) return res.status(404).json({ error: 'Unknown thread' });
    res.json(getChatHistory(t, 200));
  }));
  app.post('/api/chat/:thread', wrap(async (req, res) => {
    const msg = String(req.body?.message || '').trim();
    if (!msg) return res.status(400).json({ error: 'Message required' });
    res.json(await chat(req.params.thread, msg.slice(0, 4000)));
  }));

  // Start fresh: see what stays and goes, then delete (only with the word DELETE).
  app.get('/api/fresh', wrap((req, res) => res.json(freshPreview())));
  app.post('/api/fresh', wrap(async (req, res) => {
    try {
      const r = startFresh({ keepIds: req.body?.keep, clearChat: req.body?.clearChat === true, confirm: String(req.body?.confirm || '') });
      const sheet = await rewriteLedger().catch((err) => `the Google Sheet was not updated: ${err.message}`);
      res.json({ ...r, sheet });
    } catch (err) {
      if (err instanceof FreshError) return res.status(400).json({ error: err.message });
      throw err;
    }
  }));
  app.get('/api/settings', wrap((req, res) => res.json({
    boss_name: getSetting('boss_name', ''),
    boss_tone: getSetting('boss_tone', ''),
    outreach_language: getSetting('outreach_language', 'English'),
  })));
  app.put('/api/settings', wrap((req, res) => {
    for (const k of ['boss_name', 'boss_tone', 'outreach_language']) {
      if (req.body?.[k] !== undefined) setSetting(k, String(req.body[k]).slice(0, 5000));
    }
    res.json({ ok: true });
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // Never show a stack trace or file paths to a visitor.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong' : 'Bad request' });
  });
  return app;
}
