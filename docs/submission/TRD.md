---
title: "OpenSign AI: Technical Requirements Document (TRD)"
subtitle: "Information Security, Protection and Cryptography project"
---

# Scope

This document describes every layer of OpenSign AI as built: the web frontend (Boss Command Center and client page), the mobile behaviour, the backend and its API, the AI agents and automation bridges, the database and Google Sheet ledger, the cloud deployment, the integrations and the development tools. All facts are taken from the source code in the GitHub repository adwaith11366/opensign-agency.

# Web frontend (Boss Command Center)

## Frameworks and libraries

The frontend is plain HTML, CSS and JavaScript with no framework and no build step. This keeps the attack surface small (no third-party UI code runs in the browser) and lets the Content-Security-Policy forbid inline scripts. The only browser library is Chart.js 4.6.1, served from the same server (`/vendor/chart.js`), for the report charts. Fonts and icons are local; demo websites load photos from Unsplash's CDN.

| File | What it is |
|---|---|
| `public/login.html`, `public/login.js` | Boss and guest sign-in, with the two-step code step |
| `public/app.html`, `public/app.js`, `public/agency.js` | Boss Command Center (all modules) |
| `public/client-login.html`, `public/client-login.js` | Client sign-in, with the two-step code step |
| `public/client.html`, `public/client.js` | Client page (project, live studio, My business tabs) |
| `public/styles.css` | Shared styles |
| `templates/cinematic/` | Template of the demo websites (CSS, animation, booking form, chatbot widget) |

## Routing, state management and responsive design

The Command Center is a single page with hash routes (`#overview`, `#board`, `#assign`, `#reports`, `#chat`, `#leads`, `#approvals`, `#launch`, `#audit`, `#settings` and others). A table of view functions maps each route to a function that fetches JSON from `/api` and draws the page. State lives on the server; the page keeps only filter values in memory, and live pages re-fetch every 5 seconds (task board, overview) or 15 seconds (lists). There is no client-side storage of data or tokens: the session is an HttpOnly cookie the script cannot read.

The layout uses CSS grid and flexbox with breakpoints at 1100 px and 800 px in the Command Center and 760 px on the client page: the sidebar becomes a top menu, grids drop to one column and tables scroll horizontally.

## Browser compatibility

The code uses standard ES2020 (async/await, optional chaining, `fetch`, `URLSearchParams`) and CSS grid, supported by current Chrome, Edge, Firefox and Safari (desktop and mobile). It was tested in Chromium 1xx through Playwright and on a phone-sized viewport.

# Mobile

The dashboard and the client page are fully responsive; there is no separate app. Supported sizes: phones from 360 px wide (Android and iPhone), tablets (768 to 1024 px) and desktops. On a phone the client's website preview has a Phone/Computer switch, buttons are at least 40 px high, and forms use the right keyboards (`inputmode="email"`, `inputmode="numeric"` with `autocomplete="one-time-code"` for two-step codes).

# Backend

## Language and framework

Node.js 22 (ES modules) with Express 5.3. Main dependencies:

| Package | Version | Use |
|---|---|---|
| express | 5.3.0 | HTTP server and routing |
| libsql | 0.5.29 | SQLite / Turso database driver |
| @googleapis/sheets | 18.3.0 | Google Sheets API (ledger) |
| nodemailer | 11.4.1 | SMTP email (local fallback) |
| @anthropic-ai/sdk | 1.12.0 | Anthropic API (optional AI provider) |
| qrcode | 1.5.4 | QR codes (menus, two-step setup) |
| chart.js | 4.6.1 | Report charts in the browser |

Cryptography uses only Node's built-in `node:crypto` (OpenSSL): scrypt, HMAC-SHA256, HMAC-SHA1 (TOTP), AES-256-GCM, HKDF-SHA256 and `randomBytes`.

## API design

The API is REST over HTTPS with JSON bodies (limit 200 kB, 4 MB for photo uploads). Resources are nouns (`/api/tasks`, `/api/leads`, `/api/workspaces/:id`), reads are GET, creation POST, partial updates PATCH or PUT, and deletion DELETE. Actions that are not plain updates are sub-resources (`/api/tasks/:id/retry`, `/api/outputs/:id/send`). Errors are JSON `{error: "message"}` with a matching status code; the message explains what to do and never includes stack traces.

## Complete API endpoint list

Access: "Public" needs no login; "Boss + guest" needs the Boss session cookie (the guest login is refused on switches and deletes, and sees emails and phones masked); "Owner only" refuses the guest; "Client" needs the client cookie and only ever reaches the client's own workspace. Every route can also return 500 on an unexpected server error (logged, with a generic message).

| Method | URL | Access | Request | Response | Status codes |
|---|---|---|---|---|---|
| GET | `/` | Public | - | Redirect to /app or /login | 302 |
| GET | `/login` | Public | - | Sign-in page (HTML) | 200 |
| GET | `/health` | Public | - | {ok: true} | 200 |
| POST | `/api/login` | Public | {username, password} | {ok, role} + session cookie, or {mfa: true, ticket} | 200, 401, 429 |
| POST | `/api/login/mfa` | Public | {ticket, code} | {ok, role} + session cookie | 200, 401, 429 |
| POST | `/api/logout` | Public | - | {ok}; cookie cleared | 200 |
| GET | `/media/:id` | Public (token) / Boss (id) | - | Image bytes | 200, 404 |
| POST | `/api/public/booking/:slug` | Public | {name, email, phone, date, time, guests, notes} | {ref, status} | 200, 400, 409, 429 |
| POST | `/api/public/order/:slug` | Public | {items, place, table, name, contact, note} | {number} | 200, 400, 429 |
| POST | `/api/public/chat/:slug` | Public | {message, history} | {reply} | 200, 400, 429 |
| GET | `/widget/chatbot.js` | Public | - | Chatbot widget script | 200 |
| GET | `/api/public/slots/:slug` | Public | ?date=YYYY-MM-DD | {slots: [HH:MM]} | 200, 400, 404 |
| GET | `/b/:token` | Restaurant (token) | - | Booking page with Confirm/Decline | 200, 404 |
| POST | `/b/:token` | Restaurant (token) | form action=confirm|decline | Result page; guest emailed | 200, 400, 404, 429 |
| GET | `/g/:token` | Guest (token) | - | Guest booking page with Cancel | 200, 404 |
| POST | `/g/:token` | Guest (token) | form action=cancel | Result page | 200, 404, 429 |
| GET | `/api/public/chat/:slug` | Public | - | Chatbot facts for the site | 200, 404 |
| GET | `/client` | Public | - | Client sign-in or client page (HTML) | 200 |
| POST | `/api/client/login` | Public | {email, password} | {ok} + client cookie, or {mfa: true, ticket} | 200, 401, 429 |
| POST | `/api/client/login/mfa` | Public | {ticket, code} | {ok} + client cookie | 200, 401, 429 |
| POST | `/api/client/logout` | Client | - | {ok} | 200 |
| GET | `/api/client/mfa` | Client | - | {enabled} | 200, 401 |
| POST | `/api/client/mfa/setup` | Client | - | {secret, otpauth, qr} | 200, 403 |
| POST | `/api/client/mfa/confirm` | Client | {code} | {ok} | 200, 400, 403 |
| POST | `/api/client/mfa/disable` | Client | {password, code} | {ok} | 200, 401, 403 |
| GET | `/api/client/project` | Client | - | Own project: stage, previews, messages, profile | 200, 401 |
| POST | `/api/client/message` | Client | {kind, section, text} | Updated project | 200, 400, 401, 429 |
| POST | `/api/client/approve` | Client | - | Updated project | 200, 400, 401 |
| GET | `/api/client/live` | Client | - | Live studio state | 200, 401 |
| POST | `/api/client/live` | Client | {text} | Studio reply and new preview | 200, 400, 401, 429 |
| GET | `/api/client/bookings` | Client | - | {upcoming, past, settings} | 200, 401 |
| POST | `/api/client/bookings/:bid` | Client | {action: confirm|decline, note} | Updated booking | 200, 400, 401, 404, 429 |
| POST | `/api/client/booking-settings` | Client | {autoConfirm, email, paused, ...} | Saved settings | 200, 400, 401 |
| GET | `/api/client/plans` | Client | - | {plans, current, quotes} | 200, 401 |
| POST | `/api/client/plans` | Client | {planId} | Updated plans | 200, 400, 401, 429 |
| POST | `/api/client/quotes` | Client | {needs, budget, deadline} | Updated plans | 200, 400, 401, 429 |
| POST | `/api/client/quotes/:qid` | Client | {accept} | Updated plans | 200, 400, 401 |
| POST | `/api/client/password` | Client | {current, next} | {ok} | 200, 400, 401, 429 |
| GET | `/api/client/profile` | Client | - | Profile (decrypted) | 200, 401 |
| POST | `/api/client/profile` | Client | {fullName, role, contactEmail, phone, company...} | Saved profile | 200, 400, 401, 429 |
| GET | `/api/client/content` | Client | - | Name, texts, menu, photos of the site | 200, 401 |
| POST | `/api/client/texts` | Client | {texts} | Updated content | 200, 400, 401, 429 |
| POST | `/api/client/menu` | Client | {menu} | Updated content | 200, 400, 401, 429 |
| POST | `/api/client/photos` | Client | {data (base64), role} | Updated content | 200, 400, 401, 413, 429 |
| POST | `/api/client/photos/:pid/remove` | Client | - | Updated content | 200, 401, 404 |
| POST | `/api/client/details` | Client | {phone, email, hours, socials...} | Updated details | 200, 400, 401, 429 |
| GET | `/client/preview/:which` | Client | - | Own draft page (sandboxed HTML) | 200, 404 |
| GET | `/app` | Boss + guest | - | Boss Command Center (HTML) | 200, 302 |
| GET | `/vendor/chart.js` | Public | - | Chart.js library | 200 |
| POST | `/api/demo-mode` | Owner only | {on, password, acceptTestMode} | {on} | 200, 401, 403, 409 |
| GET | `/api/held-emails` | Boss + guest | - | Emails held by demo mode | 200 |
| GET | `/api/guest-login` | Boss + guest | - | {login: {username, on, last_login}} | 200 |
| POST | `/api/guest-login` | Owner only | - | {username, password, mfa: {secret, qr}} shown once | 200, 403 |
| GET | `/api/mfa` | Boss + guest | - | {owner, guest, forcedOff} | 200 |
| POST | `/api/mfa/setup` | Owner only | - | {secret, otpauth, qr} | 200, 403 |
| POST | `/api/mfa/confirm` | Owner only | {code} | {ok} | 200, 400, 403 |
| POST | `/api/mfa/disable` | Owner only | {password, code} | {ok} | 200, 401, 403 |
| GET | `/api/demo-client` | Boss + guest | - | {client: {email, workspaceId, lastLogin}} | 200 |
| POST | `/api/demo-client` | Owner only | - | {email, password, mfa} shown once | 200, 403 |
| GET | `/api/audit` | Boss + guest | ?limit&actor&q&failed | Audit entries, newest first | 200 |
| PUT | `/api/guest-login` | Owner only | {on} | Guest login info | 200, 400, 403 |
| POST | `/api/workspaces/:id/view-as-client` | Owner; guest for the demo client | - | {url} + client cookie | 200, 400, 403, 404 |
| GET | `/api/launch` | Boss + guest | - | {rows, totals, demoMode, mail, queue} | 200 |
| GET | `/api/launch/sendable` | Boss + guest | - | Approved emails: [{id, title, to}] | 200 |
| POST | `/api/launch/send-all` | Owner only | {confirm: "SEND", count} | Queue status | 200, 400, 403 |
| POST | `/api/launch/stop` | Boss + guest | - | {stopped, queued, sent} | 200 |
| GET | `/api/places` | Boss + guest | - | {districts, towns} | 200 |
| GET | `/api/system` | Boss + guest | - | AI, sheet, mail, demo mode, role | 200 |
| GET | `/api/employees` | Boss + guest | - | 8 employees with current task, status, today output | 200 |
| GET | `/api/tasks` | Boss + guest | ?agent&status&priority&from&to | Tasks | 200 |
| POST | `/api/tasks` | Boss + guest | {title, description, agent, priority, deadline} | Created task (Queued) | 201, 400 |
| GET | `/api/tasks/:id` | Boss + guest | - | Task with events, outputs, sub-tasks | 200, 404 |
| PATCH | `/api/tasks/:id` | Boss + guest | {title, priority, deadline, ...} | Updated task | 200, 400, 404 |
| POST | `/api/tasks/:id/status` | Boss + guest | {status, note} | Updated task | 200, 400, 404 |
| POST | `/api/tasks/:id/retry` | Boss + guest | - | Task back to Queued | 200, 400, 404 |
| GET | `/api/leads` | Boss + guest | ?task | Leads (emails and phones masked for the guest) | 200 |
| PATCH | `/api/leads/:id` | Boss + guest | {status, notes, email, ...} | Updated lead | 200, 400, 404 |
| GET | `/api/outputs` | Boss + guest | ?status&kind&agent | Outputs with recipient | 200 |
| PATCH | `/api/outputs/:id` | Boss + guest | {title, body} | Edited output | 200, 400, 404 |
| GET | `/api/packages` | Boss + guest | - | Per-lead packages (email, message, site) | 200 |
| POST | `/api/packages` | Boss + guest | {leadIds} | Started tasks | 200, 400 |
| POST | `/api/packages/:lead/approve` | Boss + guest | - | Approved package | 200, 400, 404 |
| GET | `/api/projects` | Boss + guest | - | Projects (searches) with progress | 200 |
| GET | `/api/projects/:id` | Boss + guest | - | Project with leads and log | 200, 404 |
| GET | `/api/photos` | Boss + guest | ?group | Photo library and added photos | 200 |
| POST | `/api/photos` | Boss + guest | {data, leadId, role} | Added photo | 200, 400, 413 |
| DELETE | `/api/photos/:id` | Owner only | - | {ok} | 200, 403, 404 |
| POST | `/api/photos/library/:id` | Boss + guest | {hide} | {ok} | 200, 404 |
| GET | `/api/leads/:id/details` | Boss + guest | - | Business details for the site | 200, 404 |
| PUT | `/api/leads/:id/details` | Boss + guest | {menu, hours, ...} | Saved details | 200, 400, 404 |
| GET | `/api/workspaces` | Boss + guest | - | Client workspaces | 200 |
| POST | `/api/workspaces` | Boss + guest | {leadId} | Workspace | 200, 400 |
| GET | `/api/workspaces/:id` | Boss + guest | - | Workspace with messages (decrypted), tasks, previews | 200, 404 |
| PUT | `/api/workspaces/:id` | Boss + guest | {wishes, deliverables, ...} | Updated workspace | 200, 400, 404 |
| GET | `/api/workspaces/:id/reset` | Boss + guest | - | What a reset would delete | 200, 404 |
| POST | `/api/workspaces/:id/reset` | Owner only | {confirm: "RESET"} | Reset summary | 200, 400, 403 |
| GET | `/api/workspaces/:id/plans` | Boss + guest | - | Client plan and quotes | 200, 404 |
| PUT | `/api/workspaces/:id/plan` | Boss + guest | {planId, status} | Updated plan | 200, 400 |
| POST | `/api/workspaces/:id/quotes/:qid` | Boss + guest | {price, description} | Written quote | 200, 400 |
| GET | `/api/workspaces/:id/client-login` | Boss + guest | - | Login info (never the password) | 200 |
| POST | `/api/workspaces/:id/client-login` | Owner only | {email} | {email, password} shown once; emailed | 200, 400, 403 |
| PUT | `/api/workspaces/:id/client-login` | Owner only | {on} | Login info | 200, 400, 403 |
| POST | `/api/workspaces/:id/message` | Boss + guest | {text, audience} | Updated workspace | 200, 400 |
| POST | `/api/workspaces/:id/plan` | Boss + guest | - | Plan proposed by the team | 200, 400 |
| POST | `/api/workspaces/:id/approve` | Boss + guest | - | Build started | 200, 400 |
| POST | `/api/workspaces/:id/final` | Boss + guest | - | Final touch started | 200, 400 |
| POST | `/api/workspaces/:id/publish` | Boss + guest | - | Published; finished email drafted | 200, 400 |
| GET | `/api/workspaces/:id/qr.svg` | Boss + guest | - | QR code for the menu | 200, 404 |
| GET | `/api/orders` | Boss + guest | ?site | QR-menu orders | 200 |
| POST | `/api/orders/:id/status` | Boss + guest | {status} | Updated order | 200, 400, 404 |
| GET | `/api/websites` | Boss + guest | - | Demo and client websites | 200 |
| PUT | `/api/websites/:id` | Boss + guest | {spec} | Saved site | 200, 400, 404 |
| POST | `/api/websites/:id/:action` | Boss + guest | action=approve|reject|rebuild... | Updated site | 200, 400, 404 |
| GET | `/api/mail` | Boss + guest | - | Sent and received mail per lead | 200 |
| POST | `/api/mail/check` | Boss + guest | - | {newReplies} | 200 |
| GET | `/api/sheet/:tab` | Boss + guest | - | Google Sheet tab rows | 200, 400 |
| POST | `/api/outputs/:id/send` | Boss + guest | {confirm: "SEND"} when live | {to, test, held} | 200, 400 |
| POST | `/api/outputs/:id/decide` | Boss + guest | {action: approve|reject|mark_sent, comment} | Decision; next task | 200, 400 |
| GET | `/api/bookings` | Boss + guest | ?site | All bookings | 200 |
| POST | `/api/bookings/:id/decide` | Boss + guest | {action, note} | Updated booking | 200, 400, 404 |
| GET | `/api/reports` | Boss + guest | ?period=day|week | Agency and per-employee KPIs | 200 |
| GET | `/api/reports/export.csv` | Boss + guest | ?period | CSV file | 200 |
| GET | `/api/brief/preview` | Boss + guest | - | Daily brief (subject, text, HTML) | 200 |
| POST | `/api/brief/send` | Boss + guest | - | {sent, subject} or {error} | 200 |
| GET | `/api/chat/:thread` | Boss + guest | - | Saved chat (decrypted) | 200 |
| POST | `/api/chat/:thread` | Boss + guest | {message} | {reply, createdTask?} | 200, 400, 503 |
| GET | `/api/fresh` | Boss + guest | - | What Start fresh would delete | 200 |
| POST | `/api/fresh` | Owner only | {confirm: "DELETE", keep} | Deleted counts | 200, 400, 403 |
| GET | `/api/settings` | Boss + guest | - | Writing settings | 200 |
| PUT | `/api/settings` | Owner only | {boss_name, outreach_language, boss_tone} | Saved | 200, 403 |


## Authentication and authorisation

There are three sign-ins, each with its own cookie. The owner signs in with `BOSS_EMAIL` (or `BOSS_USERNAME`) and `BOSS_PASSWORD` from the environment, compared in constant time. The guest login is generated by the owner (12-character random password, stored as a salted scrypt hash). Clients sign in with their email and a generated password stored as a salted scrypt hash (N = 16384, r = 8, p = 1, 32-byte output, 16-byte random salt per password).

After a correct password, if two-step login is on, the server returns a signed ticket (HMAC-SHA256, valid 5 minutes) instead of a session; the session is issued only after a correct TOTP code. Sessions are cookies of the form `base64url(payload).HMAC-SHA256(payload)` with role and expiry inside; the owner's and guest's cookie (`os_session`) lasts 12 hours, the client's (`os_client`, signed with a different context) 3 days. Cookies are HttpOnly, SameSite=Lax, and Secure over HTTPS.

Authorisation is checked on the server for every request: `requireBoss` guards `/app`, `/files` and `/api`; a guest guard refuses DELETE and the switches (settings, demo mode, guest login, reset, Start fresh, client logins); owner-only routes check the role; client routes resolve the workspace from the signed cookie, never from a parameter, so a client cannot ask for another client's data.

## Validation and error handling

Inputs are validated on the server: lengths are clipped, emails and dates checked by pattern, enumerations (status, priority, plan) checked against allowed values, booking dates limited to 60 days ahead and to opening hours, uploads limited in size and type. SQL is always parameterised (`db.prepare(...).run(?)`). Error classes (`TaskError`, `ApprovalError`, `MailError`, `ClientError` and others) map to 400; anything else is logged and returned as 500 with the error message but no stack trace. Public endpoints have rate limits (bookings, orders, chatbot, client messages), returning 429.

# AI agents and automation

## ai-employees repository and .installed.json

Each of the 8 employees is built from a kit of the ai-employees repository (licence in `employees/LICENSE-ai-employees.txt`). The kits are installed in `employees/<name>/` and each has a `.installed.json` receipt: schema `ai-employee-receipt/1`, the kit's slug and version, the standard version, the install date and a hash of every installed file, so a changed file can be detected.

| Employee | Role | Kit |
|---|---|---|
| Mara | Project Manager (Chief of Staff) | chief-of-staff |
| Andris | Lead Scout | gtm-engineer |
| Elina | Outreach and Content Writer | sales-employee |
| Janis | Sales and Intake | sales-employee |
| Liva | Brand Designer | social-media-employee |
| Arturs | Web Builder | web-dev-employee |
| Rita | Chatbot Engineer | customer-satisfaction-employee |
| Oskars | Site Care Auditor | seo-employee |

## LLM and AI models

`AI_PROVIDER` chooses the model: `groq` on Render (model `openai/gpt-oss-120b` through the Groq API), `anthropic` (Claude through the Anthropic API) or `ollama` (a local model, default `qwen3.5:4b`) on a PC. The code asks for structured JSON with a schema (`generateJson`) or for tool calls (`toolChat`), never for free text that is executed. When no model is available, the agents fall back to keyword rules (Mara's routing, Andris's search plan) or mark the task Blocked with a reason.

## Agent orchestration

A worker (`src/workflow/worker.js`) checks every 4 seconds; each idle employee takes its oldest Queued task, sets it In Progress, runs its handler, and sets it Completed (with a summary and output link) or Blocked (with the reason). Mara splits a task into sub-tasks for specialists with the AI model, or routes it by keywords. A lead search by Andris opens a project and hands businesses to the team in groups as they are found: Liva, Elina and Janis start at once; Arturs builds after Liva's brand kit; Rita and Oskars follow. Every status change is written to `task_events` and to the ledger.

## Automation bridges

Google Sheets: `src/bridges/sheets.js` signs in as a service account (JWT) and writes the ledger rows; failed writes are marked and retried every minute. Email: `src/bridges/mailer.js` sends through Brevo when `BREVO_API_KEY` is set, otherwise through the agency's Gmail Apps Script webhook (shared secret, daily limit), otherwise SMTP; replies are collected from the script every 10 minutes. Dashboard: all data the dashboard shows comes from the same database the agents write. Chat: `src/chat/assistant.js` lets the model call 10 data tools.

## How the Project Manager chat answers from real data

The chat with Mara gives the model only tools, never the data itself in the prompt: `get_overview`, `list_tasks`, `get_task`, `get_leads`, `get_posts`, `employee_report`, `get_mail`, `get_projects`, `get_websites`, `list_pending_approvals` and `create_task`. Each tool runs a database query and returns JSON. The system prompt tells the model to answer only from tool results and to say when the data does not contain the answer. Because the ledger is written from the same rows, the chat, the dashboard and the Google Sheet agree.

# Database and Google Sheet ledger

## Database type and reason

SQLite through libSQL: a local file on a PC, Turso (hosted libSQL, connection over TLS) on Render (`USE_TURSO=1`). Reasons: relational data with foreign keys and transactions, zero administration, a free hosted tier, the same SQL locally and in the cloud, and a database that survives Render redeploys (the container's disk does not).

## Tables and fields

| Table | Purpose | Fields |
|---|---|---|
| `audit_log` | Security audit trail (365 days). | id, at, actor, role, action, target, ok, ip |
| `bookings` | Table bookings from website visitors (deleted after 180 days). | id, client_slug, name, contact, when_text, party_size, message, source, created_at, date, time, guests, email, phone, status, ref, token, guest_token, decided_at, decided_by, note, notify_error |
| `business_details` | Menu, hours and other facts for a business site. | lead_id, data, updated_at |
| `chat_messages` | Chat with Mara and the employees (content encrypted). | id, thread, role, content, created_at |
| `client_accounts` | Client logins: email, scrypt hash and salt, profile and two-step secret (both encrypted). | id, workspace_id, username, pass_hash, pass_salt, disabled, created_at, last_login, email, profile, mfa |
| `email_log` | Every email the system sent or held. | id, kind, to_addr, subject, provider, status, error, ref, created_at |
| `files` | Generated site files, kept in the database so they survive a redeploy. | path, content, updated_at |
| `leads` | Businesses found by Andris: contact, town, need, evidence, score, status. | id, name, category, address, district, phone, email, website, instagram, facebook, lat, lon, source, source_ref, missing, status, notes, found_by_task, created_at, updated_at, need, score, evidence, checked_at, hours, details, city |
| `media` | Photos and logos (served by random token). | id, kind, role, ref, lead_id, group_key, mime, data, url, alt, source, licence, focus, created_at, token |
| `orders` | QR-menu orders. | id, client_slug, number, items, total, place, table_no, name, contact, note, status, created_at |
| `outputs` | Everything an employee produces (email, message, post, website, chatbot, brief, audit) and its approval state. | id, task_id, agent, kind, title, platform, body, path, lead_id, client_slug, status, boss_comment, created_at, approved_at, published_at, edited_at |
| `project_leads` | Which leads belong to which project. | project_id, lead_id, added_at |
| `project_log` | Notes on a project by the team. | id, project_id, at, actor, note |
| `projects` | A search and the businesses it found. | id, task_id, title, wanted, status, created_at, updated_at |
| `received_messages` | Replies collected from the mailbox. | message_id, thread_id, lead_id, from_addr, body, test, task_id, received_at |
| `send_queue` | Send all approved: queued, sent, skipped. | output_id, queued_at, status, note, done_at |
| `sent_messages` | Emails sent per output (real or test/held). | id, output_id, lead_id, to_addr, thread_id, message_id, test, sent_at |
| `settings` | Key-value settings (demo mode, guest login, MFA secrets encrypted). | key, value |
| `task_events` | Every status change of a task (who, from, to, when, note): the task timeline. | id, task_id, at, actor, from_status, to_status, note |
| `tasks` | Every task: id (TASK-...), title, employee, priority, status, deadline, output, blocked reason, times, ledger sync state. | id, task_id, title, description, assigned_by, agent, priority, status, deadline, parent_task_id, output_link, output_summary, blocked_reason, created_at, started_at, completed_at, updated_at, sheet_synced_at, sheet_error, lead_id, project_id |
| `workspace_messages` | Messages in a client workspace (text encrypted). | id, workspace_id, who, text, at, audience |
| `workspaces` | A client project: stage, deliverables, wishes, plan, site. | id, lead_id, title, status, deliverables, wishes, plan, extra, site_output_id, handoff, created_at, updated_at |

## Ledger columns

The Google Sheet tab "Ledger" has the 9 required columns in the required order, then 3 extra: Task ID, Timestamp, Assigned By, Agent Name, Task Description, Priority, Status, Output / Result Link, Completion Time, Deadline, Blocked Reason, Updated At. Statuses are Queued, In Progress, Blocked, Completed; priorities Low, Medium, High, Urgent. Further tabs show leads, company mail and reports.

## Chat history storage

Chat threads (`mara` and one per employee) are stored in `chat_messages`; the message text is encrypted with AES-256-GCM before it is written and decrypted when read, so a copy of the database does not reveal it.

## Backup and data integrity

Turso keeps the database outside the Render container; Turso's own point-in-time backups apply on its plans, and a full copy can be taken with `scripts/copy-to-turso.js` (copy between databases) or a SQLite dump. The ledger in Google Sheets is a second, human-readable record of every task. Integrity: writes that belong together run in transactions (`tx()`); AES-GCM authentication tags detect any change to an encrypted value; cookies and tickets are HMAC-signed; `.installed.json` hashes detect changed agent files.

# Cloud deployment

## Hosting platform and public URL

Render web service `opensign-studio` (Node 22, `npm start`), HTTPS with Render's certificate. The public address is given in the Credentials and Access document. Localhost is used only for development.

## Deployment architecture

Browsers reach Render over HTTPS; the Node process serves the pages, the API and the public demo sites, runs the worker in the same process, and connects over TLS to Turso, Google Sheets, the mail webhook, Groq and OpenStreetMap. See the deployment diagram.

![Deployment diagram](diagrams/png/16-deployment.png)

## Environment variables and configuration

| Variable | Purpose |
|---|---|
| `BOSS_EMAIL`, `BOSS_USERNAME`, `BOSS_PASSWORD` | Owner sign-in |
| `SESSION_SECRET` | Key for signing cookies and tickets (HMAC) |
| `DATA_ENCRYPTION_KEY`, `DATA_ENCRYPTION_KEY_OLD` | AES-256 key for data at rest; old key during rotation |
| `BOSS_MFA_OFF` | Emergency switch for the owner's two-step login (lost phone) |
| `DEMO_MODE` | Force demo mode on or off |
| `PORT`, `HOST`, `TRUST_PROXY`, `PUBLIC_URL`, `RENDER_EXTERNAL_URL`, `DASHBOARD_URL` | Server address and proxy trust |
| `DATABASE_PATH`, `DATA_DIR`, `USE_TURSO`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Database and data folder |
| `AI_PROVIDER`, `GROQ_API_KEY`, `GROQ_MODEL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_MODEL`, `OLLAMA_URL`, `OLLAMA_MODEL`, `OLLAMA_NUM_CTX` | AI model |
| `LEDGER_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_BASE64`, `GOOGLE_SERVICE_ACCOUNT_FILE`, `LEDGER_SYNC` | Google Sheet ledger |
| `MAIL_WEBHOOK_URL`, `MAIL_WEBHOOK_SECRET`, `BREVO_API_KEY`, `BREVO_API_URL`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `AGENCY_EMAIL`, `AGENCY_NAME` | Email |
| `BRIEF_TO`, `BRIEF_TIME`, `AGENCY_TIMEZONE` | Daily brief (default 08:00, Europe/Riga) |
| `OVERPASS_URL`, `NOMINATIM_URL` | OpenStreetMap services (override) |
| `WORKER_INTERVAL_MS`, `SEND_PAUSE_MS` | Worker and send-queue timing |

Secrets are set in Render's dashboard (`sync: false` in `render.yaml`), never in the repository; `.env.example` lists the variables without values.

## CI/CD pipeline

GitHub Actions (`.github/workflows/ci.yml`) runs on every push and pull request: the test suite (138 tests), `npm audit --omit=dev --audit-level=high`, and a gitleaks scan of the whole history for secrets. Dependabot opens weekly pull requests for outdated npm packages and GitHub Actions. Deployment is manual (`autoDeploy: false`): the owner deploys a tested commit from Render's dashboard, so nothing reaches the live site without a decision.

# Integrations

| Integration | Use | Authentication |
|---|---|---|
| Google Sheets API v4 | Ledger and report tabs | Service account (JWT), sheet shared only with it and the owner |
| Gmail Apps Script webhook | Sending email, collecting replies, daily brief | Shared secret (`MAIL_WEBHOOK_SECRET`) |
| Brevo (optional) | Transactional email | API key |
| Groq API | LLM for agents and chat | API key |
| Anthropic API (optional) | LLM | API key |
| OpenStreetMap Overpass and Nominatim | Business listings | None (public, rate-limited, identified User-Agent) |
| Unsplash CDN | Photos on demo websites | None (public images, credited) |
| Turso | Database | Auth token |
| GitHub | Code, CI, Dependabot | Owner account |
| Render | Hosting, TLS | Owner account |

# Development tools

Visual Studio Code, Git and GitHub, Node.js 22 and npm, the Node test runner (`node --test`), Playwright with Chromium (screenshots and browser checks), curl and the browser's developer tools for API testing, gitleaks and `npm audit` for security checks, Mermaid for diagrams, pandoc and LibreOffice for documents, and Claude Code as an AI coding assistant (see the declaration of AI tool usage in the final report).
