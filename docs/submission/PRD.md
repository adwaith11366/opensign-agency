---
title: "OpenSign AI: Product Requirements Document (PRD)"
subtitle: "Information Security, Protection and Cryptography project"
---

# Product overview

OpenSign AI is an autonomous AI agency that finds small businesses in Latvia whose online presence is missing or weak (no website, only a social page, a broken site, no online booking), prepares a personalised demo website, chatbot and outreach email for each of them, and, after the owner of the agency approves, contacts them and turns interested businesses into clients. It started in Riga and now searches any Latvian town or the whole country.

The agency is run by eight AI employees: one project manager (Mara) and seven specialists. The human owner, called the Boss, directs them from the Boss Command Center, a web dashboard hosted on Render over HTTPS. Every task is written to a Google Sheet ledger, and a daily email brief reports what was completed, what is in progress and what is blocked.

There are four kinds of users. The Boss has full control. A guest login lets a lecturer or visitor try the whole Command Center in demo mode with contact details masked. Clients sign in to their own workspace, where they review their website, request changes from the web builder while they watch, answer table bookings, choose a plan and manage their profile. Visitors to the finished websites book tables and ask the website's chatbot.

# Goals and objectives

The business goal is a repeatable way to win web-design clients among small Latvian businesses at a low cost per client: the agents do the searching, writing and building, and the Boss spends time only on decisions. A measurable target for the first release is 20 qualified leads, each with a demo website and an approved email, prepared in one working day.

The user goals differ by role. The Boss wants to see the whole agency on one screen, assign work in plain language, and approve anything before it reaches a business. A client wants to see their website, ask for changes and get them quickly, and handle bookings without technical knowledge. A website visitor wants to book a table or get an answer in seconds.

The project goals come from the course assignment: a hosted, working system with five Boss modules (task assignment, live task board, reports, chat with the project manager and employees, employee overview), role-based dashboards, a live Google Sheet ledger, a daily email report, and security controls that are implemented in the code and shown with evidence.

The security goals follow the CIA triad. Confidentiality: personal data (leads' contacts, client profiles, chat history) is visible only to roles that need it, encrypted at rest where it is most sensitive, and encrypted in transit everywhere. Integrity: only the Boss can approve and send work; every change is recorded in an audit log; tokens and cookies are signed. Availability: the agency keeps working when the AI model, the map service or the Google Sheet is unavailable (tasks are marked Blocked with a reason, ledger rows are retried, and searches fall back to a second map service).

# Target users and personas

The personas below are made-up representatives of each user group, not real people.

**Persona 1: the Boss (founder and only human employee).** A student founder running the agency alone. Comfortable with a laptop and a phone, not a full-time developer. Wants to approve every email to a business, needs to see what each agent did and why something is blocked, and works from Riga. Main risk to the Boss: an agent emailing a business something wrong or embarrassing, or a leak of business contacts.

**Persona 2: the client (Laura, café owner in Riga).** Runs a small café with an Instagram page and no website. Uses her phone for most things. Wants a good-looking website quickly, wants to ask for changes in plain words, and wants table bookings in one place. Does not want to learn a content management system. Main risk to her: someone else seeing her customers' bookings or her personal details.

**Persona 3: the lecturer (guest login).** Assesses the project. Needs to try every module and see that security works, without being able to send emails, change logins or see real people's contact details.

**Persona 4: the website visitor (a guest of the café).** Wants to see the menu, book a table for Friday evening and get a confirmation by email.

# User stories

| ID | As a... | I want... | so that... |
|---|---|---|---|
| US-01 | Boss | to assign a task in plain words to Mara or any employee, with priority and deadline | work starts without me planning every step |
| US-02 | Boss | to see every task with its status, filtered by employee, status, date and priority | I know what is running and what is stuck |
| US-03 | Boss | to read why a task is blocked and retry it | I can unblock the agency quickly |
| US-04 | Boss | per-employee and agency reports for a day or a week, with charts and CSV export | I can measure the agency |
| US-05 | Boss | to ask Mara questions like "Which tasks are blocked, and why?" and get answers from the real data | I don't have to search the dashboard |
| US-06 | Boss | to create a task from the chat | I can act on an answer straight away |
| US-07 | Boss | a card for each of the 8 employees with role, current task, status and today's output | I see the team at a glance |
| US-08 | Boss | Andris to find businesses without a website in any Latvian town | the agency has leads every day |
| US-09 | Boss | to approve, edit or reject every email, website and post before it goes out | nothing reaches a business without my decision |
| US-10 | Boss | to be asked twice before an email goes to a business | a slip of the finger never sends anything |
| US-11 | Boss | demo mode, in which nothing is sent | I can prepare everything and test safely |
| US-12 | Boss | a daily email at 08:00 with completed, in-progress and blocked work and KPIs | I know the state of the agency without signing in |
| US-13 | Boss | two-step login and an audit log | a stolen password is not enough and I can see who did what |
| US-14 | Client | to sign in with my email and password (and a code if I turn it on) | only I can open my project |
| US-15 | Client | to see my website on a computer and phone view and ask Arturs for changes | I get the site I want |
| US-16 | Client | to confirm or decline table bookings and set opening rules | bookings are handled in one place |
| US-17 | Client | to choose a plan or ask for a quote | I know what I pay |
| US-18 | Visitor | to book a table and get an email confirmation | I know my table is held |
| US-19 | Lecturer | a guest login that shows everything but cannot send, delete or see contact details | I can assess the project safely |

# Functional requirements

The five Boss Command Center modules are marked (A) to (E).

| ID | Requirement | Module |
|---|---|---|
| FR-01 | The Boss can create a task with title, description, employee (Mara or any of the 7), priority (Low, Medium, High, Urgent) and deadline. | A |
| FR-02 | Each new task gets a unique id (TASK-...) and is written to the database and to the Google Sheet ledger with the 9 required columns. | A |
| FR-03 | Task status changes automatically: Queued, then In Progress when an employee picks it up, then Completed or Blocked with a reason; each change updates the ledger row. | A, B |
| FR-04 | Mara splits a task into sub-tasks for the right specialists (with the AI model) or routes it by keywords (without it). | A |
| FR-05 | The Live Task Board lists every task by every employee, refreshes every 5 seconds, filters by employee, status, date and priority, and opens a task's details, output and timeline. | B |
| FR-06 | A blocked task shows its reason and can be retried. | B |
| FR-07 | Reports show per-employee and agency KPIs for today or this week, with charts, and export to CSV. | C |
| FR-08 | The chat with Mara answers only from tool calls on the live database (tasks, leads, posts, mail, projects, websites, approvals, employee reports). | D |
| FR-09 | The chat can create a task when the Boss asks, with the employee, title and deadline he gives. | D |
| FR-10 | The Boss can chat with each employee; every thread is saved and shown again. | D |
| FR-11 | The Employee Overview shows a card for each of the 8 employees: name, role, current task, status and today's output count. | E |
| FR-12 | Andris finds real businesses on OpenStreetMap in Riga, a Riga district, any Latvian town, or the whole country town by town, and keeps only independent, contactable, new businesses with evidence of a need. | Sales |
| FR-13 | For each lead the team prepares a brand kit, a demo website, a chatbot, a site check, a first email, a short message and a follow-up. | Sales |
| FR-14 | Leads have a list with search and filters (need, priority, kind, town, open or closed), a details page, statuses (New to Won), and CSV export. | Sales |
| FR-15 | Every email, website and post waits in Approvals; the Boss approves, edits, rejects with a comment, or sends. | Sales |
| FR-16 | Sending to a business needs two confirmations (a yes, then typing SEND), checked on the server. | Sales |
| FR-17 | Ready to launch lists each business with what is ready and what is missing; Send all approved sends only approved emails within the daily limit, and can be stopped. | Sales |
| FR-18 | Replies from businesses are collected every 10 minutes and become a task for Janis. | Sales |
| FR-19 | A client workspace tracks a project through six stages (Collecting to Published) with messages, deliverables and previews. | Client |
| FR-20 | The Boss creates a client login; the client signs in, sets up a profile, changes the password, and can turn on two-step login. | Client |
| FR-21 | In the live studio the client asks Arturs for changes and sees the website update on computer and phone views. | Client |
| FR-22 | The client edits the name, texts, menu, photos and contact details of the site. | Client |
| FR-23 | The client sees, confirms and declines table bookings and sets booking rules. | Client |
| FR-24 | The client chooses Starter (EUR 10.99), Pro (EUR 24.99) or Business (EUR 59.99) a month, or asks for a one-time quote; no payment is taken in this release. | Client |
| FR-25 | Website visitors can book a table (date within 60 days, opening hours, party size, notice) and ask the site's chatbot. | Public |
| FR-26 | A daily email brief is sent at 08:00 Riga time with tasks completed, in progress and blocked, and KPIs per employee. | Reports |
| FR-27 | Demo mode (on by default) holds every outgoing email; only the owner can go live, with password and two confirmations. | Admin |
| FR-28 | The owner can create a guest login and a demo client (a made-up café) for assessment. | Admin |
| FR-29 | The audit log page lists sign-ins, failures, lockouts and every change, with filters and CSV export. | Admin |

# Security requirements

| ID | Requirement |
|---|---|
| SR-01 | All traffic uses HTTPS (TLS at Render); HSTS is sent over HTTPS. |
| SR-02 | Each role has its own login: owner (environment credentials), guest (generated, scrypt-hashed), client (scrypt-hashed, per workspace). |
| SR-03 | Passwords are stored only as salted scrypt hashes and compared in constant time. |
| SR-04 | Two-step login with TOTP (RFC 6238) is available to the owner and clients and always on for the guest login; each code works once. |
| SR-05 | Sessions are signed cookies (HMAC-SHA256), HttpOnly, SameSite=Lax, Secure over HTTPS; owner sessions expire after 12 hours, client sessions after 3 days. |
| SR-06 | Five failed sign-ins lock an account for 15 minutes; eight from one address block that address for 10 minutes. |
| SR-07 | Role-based access control is enforced on the server: clients see only their own workspace; the guest cannot change switches, logins, delete, or open real clients' pages. |
| SR-08 | The guest login sees email addresses and phone numbers masked in every API answer. |
| SR-09 | Chat history, workspace messages, client profiles and two-step secrets are encrypted at rest with AES-256-GCM; keys come from the environment and can be rotated. |
| SR-10 | No secret is in the repository; secrets live in environment variables; CI scans every push for leaked secrets. |
| SR-11 | Security headers: Content-Security-Policy without inline scripts, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy. |
| SR-12 | Every change and every sign-in attempt is written to an audit log without passwords or message text; kept 365 days. |
| SR-13 | AI agents cannot send email or publish; the Boss approves and confirms; agents ask instead of inventing missing facts. |
| SR-14 | Input is validated on the server (lengths, formats, allowed values); public endpoints are rate-limited. |
| SR-15 | Public demo sites are sandboxed (CSP sandbox) and draft sites are not public. |
| SR-16 | Dependencies are audited in CI (npm audit) and updated by Dependabot. |
| SR-17 | Personal data has retention limits: bookings 180 days, audit log 365 days. |

# Non-functional requirements

Performance: dashboard pages load in under 2 seconds on a normal connection; the task board refreshes every 5 seconds without reloading the page; a lead search of 20 businesses finishes in a few minutes, limited by the public map services. Scalability: one Render instance serves one agency; the database (Turso, libSQL) and the ledger scale to thousands of tasks; search is batched town by town. Security: SR-01 to SR-17. Privacy: GDPR principles (lawful basis, data minimisation, retention, access only by role). Usability: plain language, no technical words for clients, every action confirmed with a short message. Accessibility: labelled form fields, keyboard-usable controls, readable contrast, alt text on images. Reliability: tasks that fail are marked Blocked with a reason instead of failing silently; ledger rows that fail to sync are retried every minute; the map search falls back from Overpass to Nominatim. Maintainability: plain JavaScript modules by concern (server, security, workflow, employees, bridges), 138 automated tests, CI on every push.

# User experience requirements

The Command Center uses one sidebar menu with every module, a mode bar that always says whether the agency is in demo mode, and toasts that confirm each action. The client page shows the project's stage, the website and the chat with Arturs side by side on a computer and stacked on a phone. Errors explain what to do next ("This account is locked for 12 more minutes after too many failed sign-ins") and never show stack traces or internal details. Anything that sends, deletes or goes live asks for confirmation; sending to a business asks twice.

# Feature prioritisation (MoSCoW)

| Priority | Features |
|---|---|
| Must have | Five Boss modules (A to E); 8 AI employees and worker; Google Sheet ledger; daily email brief; Boss approval before any send; owner, guest and client logins; HTTPS; hashed passwords; RBAC on the server; demo mode; audit log; two-step login; encryption at rest; secrets in environment only |
| Should have | Lead search in any Latvian town; demo websites with chatbot; client live studio; bookings; Ready to launch and Send all approved; guest masking; CI with npm audit and secret scan |
| Could have | Plans and quotes page (without payment); photo checks; motion styles per site; demo client |
| Won't have (this release) | Real payments (Stripe or Wise); custom domains; other countries (Spain, India, UAE, Qatar); hardware security keys |

# Assumptions and dependencies

The agency depends on: Render (hosting, TLS), Turso (database), Google Sheets API with a service account (ledger), a Gmail Apps Script webhook or Brevo (email), Groq (LLM API; Anthropic or a local Ollama model can replace it), OpenStreetMap Overpass and Nominatim (business listings), and GitHub (code and CI). It assumes the businesses' public listings on OpenStreetMap are correct, that the Boss reviews every outgoing message, and that clients have an email address. Cold email to businesses is assumed lawful under legitimate interest in Latvia for business addresses; this needs legal confirmation before going live (see the legal draft).

# Success metrics and KPIs

| Area | KPI | Target |
|---|---|---|
| Agency | Qualified leads per day | 20 |
| Agency | Leads with a demo site and approved email | 80% |
| Agency | Ledger matches dashboard | 100% of tasks |
| Agency | Daily brief sent by 08:00 | every day |
| Employees | Mara: blocked tasks cleared within 24 h | 90% |
| Employees | Andris: share of leads with a contact | 100% (only contactable leads are kept) |
| Employees | Elina: Boss approval rate of drafts | 70% or more |
| Employees | Arturs: days from brief to demo | under 1 |
| Security | Failed sign-in attempts blocked after the limit | 100% |
| Security | Known vulnerabilities in dependencies (npm audit, high) | 0 |
| Security | Secrets found in the repository (gitleaks) | 0 |
| Security | Emails sent without two confirmations | 0 |

# Release scope

Version 1 (this submission, December 2026) includes everything marked Must and Should above, plus the plans page, photo checks, motion styles and the demo client. Planned for later versions: real payments through Stripe or Wise, custom domains bought with the client's money, legal texts finished with a lawyer, other countries (Spain, India with Kerala first, Dubai and Qatar) with their own languages, currencies and time zones, and hardware security keys (WebAuthn) for the owner.
