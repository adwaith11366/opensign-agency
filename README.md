# OpenSign AI

An autonomous AI agency for small businesses in Latvia. Eight AI employees (a project manager and seven specialists) find local businesses with no website or online booking, build each one a demo website with a booking form and a chatbot, write to the owner, and turn interested businesses into clients with their own workspace. The human owner (the Boss) directs them from the Boss Command Center and approves everything before it reaches a business. Every task is written to a Google Sheet ledger, and a daily email brief reports what was done.

- GitHub: https://github.com/adwaith11366/opensign-agency
- Live URL, test logins and the screen recording link: see `Credentials_and_Access.pdf` in the submission ZIP (never in this repository).
- Documentation: `docs/submission/` (PRD, TRD, security and cryptography design, threat model, UI/UX, flows, schema and diagrams, implementation plan, security testing report).

| Employee | Role | ai-employees kit |
| --- | --- | --- |
| Mara | Project Manager (Chief of Staff) | chief-of-staff |
| Andris | Lead Scout | gtm-engineer |
| Elina | Outreach and Content Writer | sales-employee |
| Janis | Sales and Intake | sales-employee |
| Liva | Brand Designer | social-media-employee |
| Arturs | Web Builder | web-dev-employee |
| Rita | Chatbot Engineer | customer-satisfaction-employee |
| Oskars | Site Care Auditor | seo-employee |

## Technologies

Node.js 22 (ES modules), Express 5, SQLite through libSQL (Turso when hosted), plain HTML/CSS/JavaScript (no framework) with Chart.js, the Google Sheets API, a Gmail Apps Script webhook (or Brevo) for email, Groq, Anthropic or a local Ollama model for the AI employees, OpenStreetMap (Overpass, Nominatim) for business listings, Render for hosting, GitHub Actions for CI. Cryptography uses Node's built-in `node:crypto` only: scrypt, HMAC-SHA256, TOTP (RFC 6238), AES-256-GCM, HKDF.

## Installation and setup

Requirements: Node.js 22 or newer, npm, git.

```bash
git clone https://github.com/adwaith11366/opensign-agency.git
cd opensign-agency
npm install
cp .env.example .env      # then fill in the values (next section)
npm test                  # 138 tests, no network needed
npm start                 # http://localhost:3000
```

Sign in at http://localhost:3000/login with `BOSS_USERNAME` (or `BOSS_EMAIL`) and `BOSS_PASSWORD` from `.env`. The agency starts in demo mode: everything works, nothing is emailed to businesses.

## Environment variables

Every variable is listed, without values, in `.env.example`; the TRD has the full table. The ones you need:

| Variable | Purpose |
| --- | --- |
| `BOSS_EMAIL` or `BOSS_USERNAME`, `BOSS_PASSWORD` | The owner's sign-in |
| `SESSION_SECRET` | At least 16 random characters; signs cookies |
| `DATA_ENCRYPTION_KEY` | 64 hex characters; AES-256 key for data at rest (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `AI_PROVIDER` and its key | `groq` + `GROQ_API_KEY`, `anthropic` + `ANTHROPIC_API_KEY`, or `ollama` (local, free) |
| `LEDGER_SHEET_ID` + `GOOGLE_SERVICE_ACCOUNT_FILE` (or `_BASE64`) | The Google Sheet ledger |
| `MAIL_WEBHOOK_URL`, `MAIL_WEBHOOK_SECRET` (or `BREVO_API_KEY`) | Email and the daily brief |
| `USE_TURSO`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Hosted database (otherwise a local SQLite file in `data/`) |
| `PUBLIC_URL` | The public address, for links in emails |

`.env` is in `.gitignore`. Never commit it.

## Configuring the AI employees (.installed.json)

Each employee's kit from https://github.com/markfulton/ai-employees (MIT licence, Mark Fulton) is installed in `employees/<name>/` by that repository's installer, which writes the `.installed.json` receipt: the kit's slug and version, the install date and a hash of every installed file. `src/config/employees.js` maps each employee to its kit, role and KPIs; `src/employees/kit.js` gives the kit's role and the agency's rules to the AI model on every task. To update a kit, run its installer again in `employees/<name>/`; the new receipt records the new version and hashes. The workflows themselves are this project's code in `src/employees/`.

## Running the frontend, backend and automation bridges

One process runs everything: `npm start` serves the Boss Command Center (`/app`), the client page (`/client`), the public demo websites (`/sites`) and the API (`/api`), and starts the worker (every 4 seconds each idle employee takes its next task), the ledger sync (retries every minute), the mail check (every 10 minutes), the send queue and the daily brief schedule (08:00 Europe/Riga).

Bridges:

- Google Sheet ledger: follow `docs/google-setup.md`, then `npm run setup:sheet` creates the Ledger tab with its headers, dropdowns and colours. `npm run ledger` prints it.
- Email: paste `docs/mail-script.gs` into a Google Apps Script in the agency's Gmail account, deploy it as a web app, and put its URL and secret in `MAIL_WEBHOOK_URL` and `MAIL_WEBHOOK_SECRET`. On a PC you can send through a Gmail account directly instead: `npm run setup:gmail` saves its address and app password into `.env`. `npm run brief:preview` shows the daily brief without sending.
- Tasks from the command line: `npm run task:add`, `npm run task:update`.

## Importing the database and the ledger

- Local: the database is `data/agency.db` (SQLite). To use an exported database, put the file there (or set `DATABASE_PATH`) and start the app; missing tables and columns are added at start, and personal data written before encryption is encrypted at start.
- Hosted: `node scripts/copy-to-turso.js` copies a local database into an empty Turso database once.
- Ledger: point `LEDGER_SHEET_ID` at a copy of the sheet, run `npm run setup:sheet`; tasks not yet in the sheet are written within a minute.

## Deployment (Render)

1. Create a Turso database (EU region) and a Render web service from this repository; `render.yaml` sets Node 22, `npm start`, and the variable names.
2. In Render, set the secret variables (`sync: false` in `render.yaml`); `SESSION_SECRET` and `DATA_ENCRYPTION_KEY` are generated by Render.
3. Deploy with Manual Deploy (auto-deploy is off on purpose), open `/health`, then sign in.
4. In Settings: set up two-step login for the owner; create the guest login and the demo client for testing.
5. Optional: GitHub, Actions, "ZAP baseline", Run workflow with the public URL; and `node scripts/security-check.mjs <public URL>`.

## Security

Owner, guest and client logins with scrypt-hashed passwords and TOTP two-step login; HMAC-signed cookies (HttpOnly, Secure, SameSite); account lockout and rate limits; role checks on the server; contact details masked for the guest login; AES-256-GCM encryption of chat history, client messages, profiles and two-step secrets, with key rotation (`scripts/rotate-data-key.js`); strict Content-Security-Policy, HSTS and other headers; sandboxed demo sites; an audit log; demo mode and two confirmations before any email reaches a business; agents that treat web, email and visitor text as data. CI runs the tests, `npm audit` and a gitleaks secret scan on every push. See `docs/submission/Security_and_Cryptography_Design.md`.

## Code map

- `server.js`: starts the web server, the worker and the schedules.
- `src/server/`: routes (`app.js`), sessions, tickets and lockout (`auth.js`).
- `src/security/`: encryption, TOTP, two-step login, audit log, guest masking, encryption migration.
- `src/workflow/`: tasks, worker, approvals, sending, workspaces, clients, bookings, plans, demo mode, demo client.
- `src/employees/`: one file per employee, the website builder and the lead search.
- `src/chat/`: the Boss chat (`assistant.js`) and the website chatbot (`visitor.js`).
- `src/reports/`: reports, KPIs and the daily brief.
- `src/bridges/`, `src/ledger/`: Google Sheets and email.
- `public/`: the Command Center, the client page and the sign-in pages.
- `templates/cinematic/`: the demo website template.
- `test/`: 138 automated tests. `scripts/`: setup, ledger, security check, key rotation.
