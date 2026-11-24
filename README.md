# OpenSign Studio

An autonomous AI agency in Riga, Latvia. Eight AI employees find local businesses with no website or online booking, write to them, build their landing page, booking form and chatbot, and check their sites every month. The Boss approves every client-facing message, design and demo in the Boss Command Center.

| Employee | Role | Installed ai-employees kit | Needs the AI model |
| --- | --- | --- | --- |
| Mara | Project Manager (Chief of Staff) | chief-of-staff | to plan; routes by keyword without it |
| Andris | Lead Scout | gtm-engineer | no (OpenStreetMap) |
| Elina | Outreach and Content Writer | sales-employee | yes |
| Janis | Sales and Intake | sales-employee | yes |
| Liva | Brand Designer | social-media-employee | yes |
| Arturs | Web Builder | web-dev-employee | yes |
| Rita | Chatbot Engineer | customer-satisfaction-employee | yes |
| Oskars | Site Care Auditor | seo-employee | no (summary with Claude) |

## How it works

```
Boss ──(dashboard, chat)──> tasks table (SQLite on a PC, Turso when hosted) ──mirror──> Google Sheet ledger
                                   │
                         worker (every 4 s): each idle employee takes its next Queued task
                                   │            In Progress -> Completed or Blocked (with the reason)
                                   ▼
                     outputs: leads, drafts, posts, brand kits, sites, chatbots, audits
                                   │
                     Approvals page: the Boss approves -> next stage is queued automatically
                                   │
                     Mara: daily brief email at 08:00 Riga time, logged as a task
```

Client pipeline: Andris finds leads → Elina drafts first messages → (Boss approves and sends) → Janis reads the reply and writes the brief → Liva makes the brand kit → (Boss approves) → Arturs builds the demo page with a booking form → (Boss approves) → Rita adds the chatbot → Oskars audits the live sites.

## Run it locally

```powershell
npm install
npm test
npm start
```

Open http://localhost:3000 and sign in with `BOSS_USERNAME` and `BOSS_PASSWORD` from `.env`.

Settings in `.env` (see `.env.example`):

- `AI_PROVIDER=ollama` (default, free): the AI employees and the chat use a local model through Ollama (`OLLAMA_MODEL`, default `qwen3.5:4b`). Keep the Ollama app running. `AI_PROVIDER=anthropic` with `ANTHROPIC_API_KEY` uses the paid Claude API instead. Without a working model, AI tasks are marked Blocked with the reason.
- `LEDGER_SHEET_ID` + `service-account.json`: mirrors every task into the Google Sheet. See [docs/google-setup.md](docs/google-setup.md).
- `GMAIL_USER` + `GMAIL_APP_PASSWORD`: sends the daily brief.

## ai-employees kits

Each employee has its own kit from https://github.com/markfulton/ai-employees (MIT, Mark Fulton), installed with the repository's own installer into `employees/<name>/`. The installer wrote each `.installed.json` receipt. `src/employees/kit.js` gives the kit's role areas and the agency's rules (the `Corrections` section of each `ROLE.md`) to the AI model on every task and chat. The kits' own scheduled routines are not used: this app's worker does the scheduling, and the workflows in `src/employees/` are this project's own code.

## Hosting (free plans, no card)

- App and worker: Render, set up by `render.yaml`. Secrets are typed into Render, never stored in this repository.
- Database and generated files: Turso (`USE_TURSO=1`). `node scripts/copy-to-turso.js` copies a local database into an empty Turso database once.
- AI: Groq (`AI_PROVIDER=groq`).
- Daily email: the Google Apps Script in `docs/mail-script.gs`, which also visits the app every 10 minutes so it stays awake.

Security: Boss-only login with limits on wrong passwords; AI-written pages run sandboxed; draft sites are private until approved; public endpoints are rate limited. See `test/security.test.js`.
## Dashboard modules

- Employees: a card per employee with role, current task, active or idle, and today's output.
- Task board: every task in columns or a table, with filters by employee, status, priority, date; click for details, output and history.
- Assign a task: to Mara (she plans and delegates) or any employee.
- Reports: daily and weekly, per employee and agency KPIs, charts, CSV download, print to PDF.
- Chat: with Mara or any employee. Answers come from tool calls on the live database; it can create tasks. History is saved.
- Leads, Approvals, Settings.

## Ledger columns

Task ID, Timestamp, Assigned By, Agent Name, Task Description, Priority, Status (Queued / In Progress / Blocked / Completed), Output / Result Link, Completion Time, then Deadline, Blocked Reason and Updated At.

## Code map

- `server.js`: starts the web server, the worker and the brief schedule.
- `src/workflow/`: tasks, the worker, approval gates.
- `src/employees/`: one file per employee.
- `src/chat/`: Boss chat (`assistant.js`) and the client-site chatbot (`visitor.js`).
- `src/reports/`: reports, KPIs and the daily brief.
- `src/bridges/`: Google Sheets and Gmail.
- `public/`: the dashboard and the chat widget.
