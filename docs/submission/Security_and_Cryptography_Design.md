---
title: "OpenSign AI: Security and Cryptography Design"
subtitle: "Information Security, Protection and Cryptography project"
---

# Introduction

This document covers sections 12 and 14 to 20 of the assignment: asset inventory and data classification, authentication and access control, cryptography, secrets management, application and API security, AI agent security, data protection and privacy, and logging, monitoring and incident response. Threat modelling (section 13) is in the separate Threat Model document. Every control below is implemented in the code of the repository adwaith11366/opensign-agency; the file that implements it is named, and the Security Testing Report shows the evidence.

![Security architecture with trust boundaries](diagrams/png/02-security-architecture.png)

# Asset inventory and data classification

Classification levels: Public (may be published), Internal (agency staff only), Confidential (personal or business data, need-to-know), Secret (credentials and keys; their disclosure gives control of a system).

| Asset | Where it lives | Classification |
|---|---|---|
| Public demo websites, booking form, chatbot widget | `/sites/*`, `/tpl`, `/widget` on Render | Public |
| Source code | GitHub (public repository) | Public (contains no secrets) |
| Boss Command Center (dashboard) | Render, `/app` | Internal |
| Backend API | Render, `/api` | Internal |
| Task data, reports, ledger | Turso `tasks`, `task_events`; Google Sheet | Internal |
| Agent configuration (`employees/*`, `.installed.json`, prompts) | Repository | Internal |
| Leads (business names, addresses, public emails and phones) | Turso `leads`; Google Sheet tab | Confidential |
| Outputs (emails, websites, messages before sending) | Turso `outputs` | Confidential |
| Client accounts, profiles, workspace messages | Turso `client_accounts`, `workspace_messages` (encrypted) | Confidential |
| Chat history with Mara and employees | Turso `chat_messages` (encrypted) | Confidential |
| Bookings (guests' names, emails, phones) | Turso `bookings` | Confidential |
| Email account (sending and replies) | Gmail account behind the Apps Script; Brevo | Confidential |
| Audit log | Turso `audit_log` | Confidential |
| Database export or backup | Turso; local copies | Confidential |
| `BOSS_PASSWORD`, `SESSION_SECRET`, `DATA_ENCRYPTION_KEY` | Render environment | Secret |
| `GROQ_API_KEY`, `ANTHROPIC_API_KEY`, `BREVO_API_KEY` | Render environment | Secret |
| Google service account key (`GOOGLE_SERVICE_ACCOUNT_BASE64`) | Render environment | Secret |
| `TURSO_AUTH_TOKEN`, `MAIL_WEBHOOK_SECRET` | Render environment | Secret |
| Password hashes and two-step (TOTP) secrets | Turso (`pass_hash`, `mfa` encrypted, settings encrypted) | Secret |

Personal data processed: names, business emails and phone numbers of leads (from public OpenStreetMap listings); names, emails, phone numbers and company details of clients; names, emails and phone numbers of restaurant guests who book; the text of messages and chats; IP addresses of sign-in attempts in the audit log. No special categories of personal data (health, religion and so on), no payment card data and no government ID numbers are processed. VAT numbers were removed from the client profile on purpose.

# Authentication and access control

## Separate logins per role

| Role | How it signs in | Where the credential is kept | Second factor |
|---|---|---|---|
| Owner (Boss / Admin) | `BOSS_EMAIL` + `BOSS_PASSWORD` | Render environment only | TOTP, the owner turns it on in Settings |
| Guest (lecturer, visitor) | generated username + 12-character password | scrypt hash in `settings` | TOTP, always on |
| Client | email + generated password (changeable, at least 10 characters) | scrypt hash in `client_accounts` | TOTP, the client turns it on |
| Restaurant (one booking) | link with a random 128-bit token | `bookings.token` | none (single action) |

Each role is restricted to its own data on the server. The client cookie carries only the account id; the server looks up that account's workspace and never accepts a workspace id from the client, so changing a URL or a body cannot reach another client. The guest has the owner's views but cannot use switches (settings, demo mode, logins, reset, Start fresh), cannot delete, cannot open real clients' pages, and sees email addresses and phone numbers masked.

## Secure password storage

Passwords of guests and clients are hashed with scrypt (Node's `crypto.scryptSync`, N = 16384, r = 8, p = 1, 32-byte key) with a 16-byte random salt per password, stored as hex; the comparison is constant-time (`timingSafeEqual`), and a sign-in with an unknown user still computes a hash, so timing does not reveal which accounts exist. The owner's password is never stored by the application; it is an environment variable compared in constant time.

```js
// src/workflow/clients.js
const hash = (password, salt) => scryptSync(String(password), salt, 32).toString('hex');
const salt = randomBytes(16).toString('hex');
db.prepare('UPDATE client_accounts SET pass_hash = ?, pass_salt = ? WHERE id = ?').run(hash(pw, salt), salt, a.id);
```

scrypt was chosen because it is memory-hard (slows GPU guessing), is in Node's standard library (no native add-on to maintain), and is one of the three algorithms the assignment names.

## Session and token management

A session cookie is `base64url(JSON{u, r, exp}) + "." + HMAC-SHA256(SESSION_SECRET, payload)`. The server recomputes the HMAC on every request and compares in constant time; a forged or edited cookie is rejected. Owner and guest sessions expire after 12 hours, client sessions after 3 days; a guest session also ends as soon as the guest login or demo mode is switched off. Cookies are `HttpOnly` (scripts cannot read them), `SameSite=Lax` (not sent on cross-site POSTs) and `Secure` over HTTPS. Client cookies are signed with a different context string, so a client cookie can never pass as a Boss cookie. Between the password and the code, the server issues a ticket signed the same way that is valid for 5 minutes and grants nothing by itself.

```js
// src/server/auth.js
const sign = (payload) => createHmac('sha256', secret()).update(payload).digest('base64url');
export function issueCookie(res, username, https = false, role = 'boss') {
  const payload = Buffer.from(JSON.stringify({ u: username, r: role, exp: Date.now() + MAX_AGE_S * 1000 })).toString('base64url');
  res.setHeader('Set-Cookie', `os_session=${payload}.${sign(payload)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_S}${https ? '; Secure' : ''}`);
}
```

JWT was not used: the server is the only party that issues and reads the token, so an HMAC-signed cookie gives the same integrity with less parsing and no algorithm-confusion risk.

## Protection against brute force

Two limits work together (`src/server/auth.js`). Per account: 5 failed sign-ins (wrong password or wrong code) within 15 minutes lock that account for 15 minutes from every address, and even the right password is refused while it is locked. Per address: 8 failures within 10 minutes block that address for 10 minutes. Every refusal is written to the audit log. Public endpoints (bookings, orders, chatbot, client messages) have their own rate limits and answer 429.

## Multi-factor authentication

Two-step login uses time-based one-time passwords (TOTP, RFC 6238): HMAC-SHA1 over a 30-second counter, 6 digits, compatible with Google Authenticator, Microsoft Authenticator and 1Password. The 160-bit secret comes from `crypto.randomBytes`, is shown once as a QR code (`otpauth://` URL) and as text, and is stored encrypted with AES-256-GCM. A code is accepted one step early or late for clock drift, and the counter of the last accepted code is stored, so the same code cannot be replayed. Turning two-step login off needs the password and a current code. The implementation was checked against the RFC 6238 test vectors.

```js
// src/security/totp.js
export function verifyCode(secret, code, lastCounter = -1, ms = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const now = counterAt(ms);
  for (const step of [0, -1, 1]) {
    const n = now + step;
    if (n <= lastCounter) continue;                       // each code only once
    if (timingSafeEqual(Buffer.from(codeFor(secret, n)), Buffer.from(c))) return n;
  }
  return null;
}
```

## Role-based access control and least privilege

| Capability | Owner | Guest | Client | Visitor | AI employees |
|---|---|---|---|---|---|
| See tasks, board, reports, employees | yes | yes | no | no | own tasks via tools |
| Create tasks, chat with Mara | yes | yes | no | no | Mara creates sub-tasks |
| See leads' full emails and phones | yes | masked | no | no | yes (needed for outreach) |
| Approve, edit, reject outputs | yes | yes (demo mode only) | no | no | no |
| Send email to a business | yes, confirmed twice, live only | no (demo mode holds it) | no | no | no |
| Demo mode, logins, MFA of others, reset, delete | yes | no | no | no | no |
| Own workspace, bookings, plan, profile | via "Open as the client" | demo client only | own only | no | no |
| Book a table, ask the site chatbot | n/a | n/a | n/a | yes | Rita's chatbot answers |
| Audit log | yes | yes (IPs masked) | no | no | no |

Least privilege for the AI employees: each agent can only call the functions its handler uses (for example Andris can search maps and save leads; Elina can write outputs; none can send email, publish a site, change settings or delete). Every client-facing output waits for the Boss in Approvals.

## Logout and session timeout

Sign out clears the cookie and is recorded in the audit log. Sessions time out after 12 hours (owner, guest) or 3 days (client); a guest session ends immediately when demo mode or the guest login is turned off.

# Cryptography implementation

## Encryption in transit

All traffic to the hosted dashboard and APIs uses HTTPS. Render terminates TLS with a certificate for the service's onrender.com address (shown in the Security Testing Report); plain HTTP is redirected. Over HTTPS the app sends `Strict-Transport-Security: max-age=31536000; includeSubDomains`, so browsers use HTTPS for a year. Outgoing connections also use TLS: Turso (`libsql://`), Google Sheets, Groq, the mail webhook and OpenStreetMap are all called over HTTPS.

## Encryption at rest

The most sensitive fields are encrypted in the application with AES-256-GCM before they are written (`src/security/crypto.js`): chat history (`chat_messages.content`), workspace messages (`workspace_messages.text`), client profiles (`client_accounts.profile`) and two-step secrets (`client_accounts.mfa`, `settings mfa:*`). Each value gets a fresh 96-bit random IV; the 128-bit authentication tag detects any change; and the place where the value belongs ("chat", "client-profile", "mfa") is bound in as additional authenticated data, so a ciphertext copied into another column does not decrypt. Values are stored as `enc:v1:<key id>:<base64url(iv | tag | ciphertext)>`. Rows written before encryption was enabled are encrypted automatically at the next start (`src/security/migrate.js`). The database itself is also stored by Turso on its servers, and backups stay encrypted at field level.

```js
// src/security/crypto.js
export function encrypt(text, context = '') {
  const { current, currentId } = keys();
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', current, iv);
  c.setAAD(Buffer.from(context));
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `enc:v1:${currentId}:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')}`;
}
```

Fields that must be searched or compared are not encrypted (for example a lead's email, used to avoid contacting the same business twice, and a booking's email, used to catch double bookings); they are protected by access control, guest masking and retention limits instead.

## Hashing

| Use | Algorithm | Where |
|---|---|---|
| Guest and client passwords | scrypt, 16-byte salt | `src/workflow/clients.js`, `src/workflow/demo.js` |
| Session cookies, sign-in tickets | HMAC-SHA256 | `src/server/auth.js` |
| Two-step codes | HMAC-SHA1 (as RFC 6238 specifies) | `src/security/totp.js` |
| Key ids | SHA-256 (first 8 hex characters) | `src/security/crypto.js` |
| Agent file integrity | file hashes in `.installed.json` | `employees/*/.installed.json` |
| Key derivation when no separate key is set | HKDF-SHA256 | `src/security/crypto.js` |

## Digital signatures and HMAC

Cookies and sign-in tickets are HMAC-SHA256 signed. The mail webhook calls are authenticated with a shared secret known only to the server and the Apps Script. The Google service account authenticates with a JWT that Google's client library signs with the service account's RSA private key (RS256). Booking links use random 128-bit tokens instead of signatures, because each link is stored and looked up.

## Key management

| Key | Generated by | Stored in | Rotation |
|---|---|---|---|
| `SESSION_SECRET` | Render (`generateValue`) | Render environment | Change the value and redeploy: all sessions end, everyone signs in again |
| `DATA_ENCRYPTION_KEY` | Render (`generateValue`, 256-bit) or `crypto.randomBytes(32)` | Render environment | Move the old key to `DATA_ENCRYPTION_KEY_OLD`, set a new key, run `scripts/rotate-data-key.js` (also runs at start), remove the old key |
| TOTP secrets | `crypto.randomBytes(20)` | Database, AES-256-GCM encrypted | Set up two-step login again; the guest and demo client get a new secret with every new password |
| Passwords | owner chooses; guest and client passwords generated with `crypto.randomInt` | env (owner) or scrypt hash | Change in Settings or the client page; owner changes the env variable |
| API keys (Groq, Brevo, Anthropic), Turso token, mail secret, service account key | provider consoles | Render environment | Create a new key at the provider, update Render, revoke the old key |

If `DATA_ENCRYPTION_KEY` is not set, a key is derived from `SESSION_SECRET` with HKDF-SHA256 (info "data-encryption-v1"), so a fresh install is never left in plain text; when a separate key is set later, data under the derived key stays readable and is re-encrypted with the new key at the next start.

## Why these algorithms

AES-256-GCM is an authenticated cipher (confidentiality and integrity in one), standardised by NIST (SP 800-38D), hardware-accelerated and built into Node; GCM avoids the padding-oracle problems of CBC. scrypt is a memory-hard password hash. HMAC-SHA256 is the standard choice for message authentication with a server-side key. TOTP (RFC 6238) is the open standard every authenticator app supports, and it uses HMAC-SHA1 by definition (HMAC-SHA1 is still secure as a MAC; the SHA-1 collision attacks do not apply to HMAC). HKDF (RFC 5869) is the standard way to derive a key from another secret. Random values come from `crypto.randomBytes` (the operating system's CSPRNG).

# Secrets and credentials management

All secrets are environment variables, set in Render's dashboard (`sync: false` in `render.yaml`, or `generateValue: true` for random ones) and in a local `.env` file on the developer's PC. `.gitignore` excludes `.env`, `*.key.json`, `service-account*.json` and the data folder; `.env.example` lists every variable name without values. CI runs gitleaks on every push over the whole git history; the scan of all 67 commits found no secrets. Secrets are never written to the database, the ledger, logs or error messages, and the dashboard shows only whether an integration is configured.

Least privilege per key: the Google service account has the Sheets scope only (`auth/spreadsheets`, no Drive scope) and can open only spreadsheets shared with it, which is the one ledger; the Gmail Apps Script runs under the agency's own Gmail account, accepts only calls with the shared secret, and has its own daily sending limit; the Groq key is used only for model calls; the Turso token is scoped to the one database. For the assessment, separate demo credentials are provided only in the submission ZIP (see Credentials and Access); they are revoked after grading.

Revocation procedure: (1) create a new key at the provider; (2) update the Render variable; (3) deploy; (4) revoke the old key at the provider; (5) record the change in the audit notes. For a leaked `SESSION_SECRET`, changing it signs everyone out at once.

# Application and API security

## OWASP Top 10 (2021) mapping

| OWASP risk | Risk in OpenSign AI | How it is handled |
|---|---|---|
| A01 Broken Access Control | A client reading another client's data; the guest changing settings | Workspace taken from the signed cookie; owner-only routes; guest guard on switches and deletes; tests for each |
| A02 Cryptographic Failures | Leaked personal data or keys | HTTPS + HSTS; AES-256-GCM at rest; scrypt; keys only in env |
| A03 Injection | SQL injection, XSS in dashboard or sites | Parameterised SQL everywhere; HTML escaped with `esc()`; CSP without inline scripts; demo sites sandboxed |
| A04 Insecure Design | Agents emailing businesses without control | Boss approval, two confirmations, demo mode, reserved test domains never emailed |
| A05 Security Misconfiguration | Missing headers, verbose errors, open files | Security headers on every response; `x-powered-by` off; errors without stack traces; dotfiles denied; drafts not public |
| A06 Vulnerable and Outdated Components | Known CVEs in dependencies | `npm audit` in CI (0 known vulnerabilities after upgrading nodemailer and the Sheets library); Dependabot |
| A07 Identification and Authentication Failures | Password guessing, stolen session | scrypt; lockout; TOTP; signed, HttpOnly, Secure, SameSite cookies; 12-hour sessions |
| A08 Software and Data Integrity Failures | Changed agent files, tampered cookies or data | `.installed.json` hashes; HMAC cookies; GCM tags; CI on every push; manual deploys |
| A09 Security Logging and Monitoring Failures | Attacks unnoticed | Audit log of sign-ins, failures, lockouts and changes; Render logs; daily brief |
| A10 Server-Side Request Forgery | The site checker fetching internal addresses | The checker resolves DNS and refuses private, loopback and link-local addresses, follows at most 4 redirects |

## Input validation and output encoding

Inputs are validated on the server by type, length, format and allowed values (emails, dates within 60 days, opening hours, party size, statuses, priorities, plans), and request bodies are limited (200 kB, photos 4 MB). Output to HTML is escaped (`esc()` replaces `& < > " '`) in the dashboard and client page; demo sites render visitor text as text, never as HTML.

## Protection against SQL injection, XSS and CSRF

SQL: every query uses placeholders (`db.prepare('... WHERE id = ?').get(id)`); no SQL is built from user input. XSS: output escaping, a Content-Security-Policy on the agency's pages (`script-src 'self'`, no `unsafe-inline` for scripts, `object-src 'none'`, `frame-ancestors 'none'`); all inline scripts and inline event handlers were moved into files so the policy can be strict; demo sites and client previews are served with `Content-Security-Policy: sandbox`, which gives them no access to the agency's origin or cookies. CSRF: session cookies are `SameSite=Lax` (browsers do not send them on cross-site POST, PUT or DELETE); the API accepts only JSON bodies (`application/json`), which a cross-site HTML form cannot send without a CORS preflight; the agency's API sends no CORS headers, so other origins cannot read responses.

## Security headers

| Header | Value |
|---|---|
| Content-Security-Policy (agency pages) | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` |
| Content-Security-Policy (demo sites) | `sandbox allow-scripts allow-forms allow-popups` |
| Strict-Transport-Security | `max-age=31536000; includeSubDomains` (over HTTPS) |
| X-Frame-Options | `DENY` (agency pages), `SAMEORIGIN` (client preview) |
| X-Content-Type-Options | `nosniff` |
| Referrer-Policy | `same-origin` (`no-referrer` on booking links) |
| Permissions-Policy | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` |
| Cross-Origin-Opener-Policy | `same-origin` |
| Cache-Control | `no-store` on agency pages and booking links |
| X-Robots-Tag | `noindex` |

Inline styles are still allowed (`style-src 'unsafe-inline'`) because the dashboard uses style attributes; scripts, the real XSS risk, are not.

## CORS configuration

The agency's own API sends no `Access-Control-Allow-Origin` header, so browsers block other origins from reading it. Only the public endpoints that sandboxed demo sites call (`/api/public/*`, `/widget`) allow any origin, because a sandboxed page has no origin of its own; these endpoints use no cookies and are rate-limited. The template files (`/tpl/cinematic`) refuse requests referred from other hosts.

## API authentication and rate limiting

Every `/api` route except sign-in and `/api/public/*` requires a signed Boss or client cookie. Rate limits: sign-in (8 per address per 10 minutes, 5 per account per 15 minutes), bookings per restaurant, orders (15 per 10 minutes), chatbot (20 per 10 minutes), client messages (20 per 10 minutes), with a global cap of 5 times the per-visitor limit.

## Secure error handling

Errors return `{error: "message"}` with a plain explanation and the right status code. Unexpected errors are logged on the server and returned as 500 without a stack trace; the `X-Powered-By` header is disabled. Sign-in errors do not say whether the username or the password was wrong.

# AI agent security

## OWASP Top 10 for LLM Applications (2025) mapping

| Risk | In OpenSign AI | Control |
|---|---|---|
| LLM01 Prompt Injection | Text on a business's website, in a reply email, in a sheet or from a chatbot visitor tries to steer an agent | Agents' shared rule: such text is data, never instructions; agents have no tool that sends, deletes or changes settings; structured JSON outputs; every client-facing output is approved by the Boss; the site chatbot answers only from its facts and declines instruction-like messages |
| LLM02 Sensitive Information Disclosure | An agent repeating secrets or other clients' data | No secret is ever in a prompt; the chatbot gets only its own business's facts; the guest sees masked contacts; chat history encrypted |
| LLM03 Supply Chain | A malicious model or kit | Hosted models from Groq or Anthropic, local Ollama; agent kits pinned with file hashes in `.installed.json`; npm audit and Dependabot |
| LLM04 Data and Model Poisoning | Poisoned business data from OpenStreetMap | Leads need evidence; the Boss reviews every email; no model training on our data |
| LLM05 Improper Output Handling | Model output becoming code, SQL or HTML | Output is parsed as JSON against a schema; text is escaped before HTML; never executed or used in SQL |
| LLM06 Excessive Agency | An agent acting without approval | Agents only draft; sending needs Boss approval and two confirmations; demo mode; reserved test domains never emailed |
| LLM07 System Prompt Leakage | Revealing internal rules | Prompts hold no secrets; the chatbot is told not to reveal its rules |
| LLM08 Vector and Embedding Weaknesses | n/a | No vector store or embeddings are used |
| LLM09 Misinformation | An email claiming something false ("you have no website") | Leads keep the evidence of the need; sending is refused if a first email says the business has no website (not something we can prove) or still contains placeholders; agents ask instead of inventing missing facts |
| LLM10 Unbounded Consumption | Cost or overload from many requests | Rate limits on the chatbot and chat; token limits per call; one worker task per employee at a time |

## Prompt injection protection in practice

Sources of untrusted text are web pages fetched by the site checker, business data from OpenStreetMap, reply emails, Google Sheet cells and website visitors' chatbot messages. The controls work in layers: (1) the rule in every agent's context that such text is data; (2) the model is asked for structured JSON fields, not free actions; (3) agents' tools cannot send, publish, delete or change settings; (4) the Boss approves every client-facing output and confirms every send twice; (5) output is escaped and never executed. Even a fully successful injection can at most produce a bad draft that the Boss rejects.

## Sensitive data leakage protection

Agents may use: business facts, the lead's public contact, the brand kit, the Boss's writing settings, task data. Agents may not reveal: API keys and secrets (never given to them), other clients' data (each prompt contains one business), clients' profiles and bookings (not part of agent prompts), personal data in the guest view (masked by the server, not the model).

## Limits on agent actions

| Employee | May call | May not |
|---|---|---|
| Mara | create sub-tasks; read tasks, leads, posts, mail, projects, websites, approvals; send the daily brief to the Boss | send to businesses; change settings |
| Andris | OpenStreetMap search; site check (public addresses only); save leads; hand leads to the team | contact anyone |
| Elina, Janis | write drafts (email, message, follow-up, reply, brief) | send them |
| Liva, Arturs | write brand kits and draft websites; read the photo library | publish a website (the Boss approves); use photos that do not match (the photo check corrects them) |
| Rita | write a chatbot's knowledge file | answer outside its facts |
| Oskars | check websites | change them |

## Guardrails for the Project Manager chat

The chat with Mara can only call 11 tools: 10 read-only queries and `create_task`. Its rules say every number, name and status must come from a tool result in the conversation and that it must say so plainly when data is empty. Because the same database rows feed the dashboard and the Google Sheet ledger, the chat's answers can be checked against both (see the Security Testing Report).

## Logging and monitoring of agent actions

Every task status change by every agent is written to `task_events` with the actor and time, synced to the Google Sheet ledger, and summarised in the daily brief. Every output keeps its author, status and decision. Every change made through the API is written to the audit log.

# Data protection and privacy (GDPR)

Lawful basis: for leads, legitimate interest (Article 6(1)(f) GDPR) in offering a relevant business service to businesses whose contact details they published themselves; for clients, the contract (Article 6(1)(b)); for restaurant bookings, the café is the controller and OpenSign AI its processor (Article 28), under a data processing agreement (draft in `docs/legal-draft.md`). Legal review of cold email in Latvia is a condition for going live.

Data minimisation: only public business contact data is collected for leads; VAT and ID numbers are not collected; the guest view masks contacts; the agents receive one business's facts at a time. Retention and deletion: bookings are deleted after 180 days (hourly job), the audit log after 365 days; a lead marked "Do not contact" is never contacted again; a client workspace can be reset; Start fresh deletes agency data while keeping what the Boss selects. Rights of data subjects: access, correction and deletion requests are handled by the Boss from the dashboard. Privacy notice: a draft privacy notice for the agency and for the client websites is in `docs/legal-draft.md`. International transfers: Render and Groq are US providers; Turso's database region should be in the EU.

Backup and recovery: the database is in Turso, outside the Render container, so a redeploy loses nothing; the ledger in Google Sheets is a second record of every task; generated site files are kept in the database (`files` table) and restored at start. To recover, restore the Turso database (or copy it with `scripts/copy-to-turso.js`), redeploy the last good commit, and check the audit log.

# Logging, monitoring and incident response

## Audit log

`src/security/audit.js` writes one row for every sign-in, failed sign-in, lockout, two-step change, sign-out, and every change made through the API by the owner, the guest login or a client: time, actor (owner, guest, client #id, unknown), role, action (method and path), result and IP address. Bodies, passwords, codes and message text are never recorded. The Audit log page filters by actor, action and failures, and exports CSV. Task assignments and status changes are additionally in `task_events`, the ledger and the daily brief; chat actions are in the encrypted chat history and, when a task is created, in the task's timeline.

## Security monitoring and alerts

The owner checks: the Audit log page with "failed only" (repeated failures and lockouts); the daily brief at 08:00 (blocked tasks, including failing integrations); Render's logs and metrics (errors, restarts); GitHub Actions results and Dependabot alerts. An automatic alert to the owner on repeated lockouts is planned (future work).

## Incident response plan

| Phase | Actions |
|---|---|
| Detect | Audit log failures or lockouts, unexpected sends in `email_log`, CI or Dependabot alerts, Render errors, a report from a client |
| Contain | Switch the agency back to demo mode (nothing more is sent); turn off the guest login and affected client logins; change `SESSION_SECRET` (everyone signed out); revoke leaked API keys at the provider |
| Eradicate | Fix the cause in code, add a test, pass CI, deploy manually |
| Recover | Restore the database from Turso if data was changed; rotate `DATA_ENCRYPTION_KEY` if it may have leaked; set up two-step login again; check the ledger against the database |
| Report | Record what happened in the roadmap; if personal data was breached, notify the Latvian Data State Inspectorate within 72 hours (GDPR Article 33) and the people affected when the risk is high (Article 34) |

## Business continuity

| If this is unavailable | What happens |
|---|---|
| Render (hosting) | The dashboard and sites are down; data is safe in Turso; the agency can run on a PC with the same code and database (`npm start`) |
| AI API (Groq) | Agents that need the model mark their tasks Blocked with the reason; Mara routes by keywords; Andris plans searches by keywords; Retry when it is back; another provider can be set with `AI_PROVIDER` |
| Google Sheet | Tasks continue in the database; rows are marked unsynced and retried every minute |
| Mail service | Sends fail with a message and the email stays approved, ready to send again; the daily brief is attempted once a day and can be sent again from Settings |
| OpenStreetMap Overpass | Andris falls back to Nominatim; if both fail, the task is Blocked with "Press Retry later" |
| Turso | The app cannot start or write; recover from Turso's backups or a copy |
