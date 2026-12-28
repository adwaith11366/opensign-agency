---
title: "OpenSign AI: Implementation Plan"
subtitle: "Information Security, Protection and Cryptography project"
---

# Development methodology

The project was built by one student developer with an AI coding assistant, in short iterations in a Kanban style: one prioritised list of work (`docs/roadmap.md` in the repository), one item in progress at a time, each item talked through and agreed before it was built, then built with tests, committed, and deployed to Render when a group of items was ready. Kanban suited a single developer better than Scrum (no team to hold sprint ceremonies with, and priorities changed as the agents were tried on real businesses), and better than Waterfall (requirements such as demo mode, the double send confirmation and the photo check came from using the system, not from an up-front specification). Every change went through: discussion and plan, implementation, automated tests (138 at submission), a browser check with Playwright, a commit, and a manual deploy.

# Phases

| Phase | What was done | Dates (from the git history) |
|---|---|---|
| Planning | Agency idea (websites for small Latvian businesses), proposal, team of 7+1 employees and their kits, tool selection (Node.js, Express, SQLite/Turso, Google Sheets, Gmail, Render) | before 24 Nov 2026 |
| Requirement analysis | Assignment requirements turned into the five modules, the ledger columns and the daily brief; security requirements | before 24 Nov 2026; PRD written 28 Dec 2026 |
| Core design | Architecture, agency team design, database and ledger design, first UI, security design | 24 to 25 Nov 2026 |
| AI agents setup and configuration | ai-employees kits installed with `.installed.json`; Mara's routing; the worker; AI providers (Ollama, Groq, Anthropic) | 24 to 30 Nov 2026 |
| Automation bridges | Google Sheet ledger and tabs, Gmail Apps Script (send, replies, daily brief), dashboard and chat from the same database | 24 Nov to 9 Dec 2026 |
| Frontend development | Boss Command Center, then client workspaces, client page, live studio, My business tabs, Ready to launch, Audit log, phone layout | 24 Nov to 28 Dec 2026 |
| Backend and API development | 130 routes; projects; packages; demo websites; bookings; plans; lead search across Latvia | 24 Nov to 22 Dec 2026 |
| Security implementation | Signed cookies, scrypt, rate limits, sandboxed sites (from the start); demo mode and guest login (11 Dec); two-step login, AES-256-GCM, lockout, audit log, headers, CI (28 Dec) | 24 Nov to 28 Dec 2026 |
| Integration and testing | Node test runner (138 tests), Playwright browser checks, tests against stand-in mail and map services | throughout |
| Security testing | npm audit, gitleaks, header checks, authentication and access tests, injection tests | 28 Dec 2026 onward |
| Deployment and hosting | Render web service with Turso; manual deploys; first full deploy confirmed working 11 Dec 2026 | 24 Nov 2026 onward |
| Documentation and presentation | Roadmap kept from the start; submission documents, diagrams, screenshots, slides | 28 Dec 2026 onward |

# Work packages

| WP | Name | Tasks | Deliverables | Responsible |
|---|---|---|---|---|
| WP1 | Agency proposal, requirement analysis and PRD | Choose the agency type and market; define services; collect the assignment's requirements; write personas, user stories, functional and security requirements | Agency Proposal, PRD | Student |
| WP2 | Agency team design (7+1) | Define the 8 employees, responsibilities, inputs, outputs, tools, KPIs, hand-overs, access rights; pick their ai-employees kits | Agency Plan, team section of the report, `src/config/employees.js` | Student |
| WP3 | Technical and security design | Architecture, TRD, database and ledger design, threat model (STRIDE), security and cryptography design, diagrams | TRD, Threat Model, Security and Cryptography Design, diagrams | Student |
| WP4 | UI/UX design | Information architecture, wireframes, design system, responsive layouts, security in the UI | UI/UX Design, screenshots | Student |
| WP5 | AI agents configuration and automation | Install kits (`.installed.json`), agent handlers, worker, Mara's routing, chat tools, Sheets and email bridges, daily brief | `employees/`, `src/employees/`, `src/workflow/worker.js`, `src/bridges/`, `src/chat/` | Student |
| WP6 | Dashboard frontend and backend | Five Boss modules, sales module, client dashboard, bookings, plans, API, database | `public/`, `src/server/`, `src/workflow/`, `src/db/` | Student |
| WP7 | Security and cryptography implementation | Authentication, scrypt, MFA, sessions, lockout, RBAC, guest masking, AES-256-GCM, key rotation, headers, CSP, audit log, secrets handling | `src/security/`, `src/server/auth.js`, `.github/workflows/ci.yml` | Student |
| WP8 | Testing and security testing | Unit, integration and browser tests; access-control tests; npm audit; gitleaks; header, injection and brute-force checks | `test/`, Security Testing Report | Student |
| WP9 | Deployment and documentation | Render and Turso setup, environment variables, README, final report, presentation, credentials document, screen recording | Hosted URL, README, Final Report, Presentation, Credentials and Access | Student |

The student did all work packages as the only team member; an AI coding assistant (Claude Code) was used for writing and reviewing code, tests and documents under the student's direction, as stated in the declaration of AI tool usage.

# Tools selected

Node.js 22 and Express 5 (one language for server and agents), SQLite via libSQL and Turso (no database administration, survives redeploys), Google Sheets API (the required ledger), Gmail Apps Script and Brevo (email without running a mail server), Groq with an open model (free tier, fast), OpenStreetMap (free business listings), Render (HTTPS hosting from GitHub), GitHub Actions (CI), Playwright (browser checks and screenshots), Mermaid (diagrams).
