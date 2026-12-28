---
title: "OpenSign AI: System Architecture and Backend Schema"
subtitle: "Information Security, Protection and Cryptography project"
---

# Diagrams

All diagrams were drawn in Mermaid; their sources are in `docs/submission/diagrams/*.mmd` in the repository and can be re-rendered with any Mermaid tool.

## System architecture

![System architecture](diagrams/png/01-system-architecture.png)

Users reach one Render web service over HTTPS. It serves the Boss Command Center, the client page and the public demo websites, runs the 8 AI employees in a worker inside the same process, and keeps all data in a Turso (libSQL) database. The ledger is written to Google Sheets, email goes through the Gmail Apps Script or Brevo, the agents use the Groq LLM API and OpenStreetMap, and GitHub holds the code and runs CI; a new version reaches Render only by a manual deploy.

## Security architecture

![Security architecture](diagrams/png/02-security-architecture.png)

Four trust boundaries: TLS at Render (HTTPS, HSTS); the application, where requests pass security headers, rate limits and lockout, authentication (scrypt, TOTP, HMAC-signed cookies) and role checks before reaching data, the guest mask, the audit log or the agents; data at rest, where sensitive fields are encrypted with AES-256-GCM before they reach Turso; and third parties, reached with keys from the environment.

## Agency workflow (Boss, Project Manager and 7 employees)

![Agency workflow (Boss, Project Manager and 7 employees)](diagrams/png/03-agency-workflow.png)

The Boss gives a task to Mara (or directly to an employee). Mara splits and routes it; Andris finds leads with a proven need and hands them to the website line (Liva, Arturs, Rita, Oskars) and the writing line (Elina, Janis). Everything client-facing stops at Approvals, where the Boss decides; approved emails are sent only after two confirmations. Replies go to Janis. Every status change of every employee is written to the Google Sheet ledger, and Mara sends the daily brief at 08:00.

## Data flow diagram, level 0 (context)

![Data flow diagram, level 0 (context)](diagrams/png/04-dfd-level0.png)

The whole agency as one process with its external entities: the Boss (tasks, approvals, questions in; dashboards, answers, daily brief out), clients, website visitors, business owners who receive approved emails and reply, OpenStreetMap (listings), the LLM API (prompts and generated text) and the Google Sheet (ledger rows).

## Data flow diagram, level 1, with trust boundary

![Data flow diagram, level 1, with trust boundary](diagrams/png/05-dfd-level1.png)

The level 0 process split into 7 processes inside the application trust boundary (authenticate, manage tasks and ledger, run AI employees, approve and send, client workspace, public sites, reports and chat) and their 6 data stores. Stores marked with an asterisk are encrypted at field level.

## Entity-relationship diagram

![Entity-relationship diagram](diagrams/png/06-er-diagram.png)

The main tables and their relations: a task has events and produces outputs and may belong to a project; a project includes leads; a lead receives outputs and emails, sends replies and can become a client workspace with one client account and many messages; a site output takes bookings and orders. Fields marked AES-256-GCM are encrypted; the password field is a scrypt hash.

## Use case diagram (Boss, Client and AI employees)

![Use case diagram (Boss, Client and AI employees)](diagrams/png/07-use-case.png)

What each actor can do. The Boss has every use case; the guest login shares the Boss's read and try use cases but not sending or switches; the client signs in, reviews the project, answers bookings and chooses a plan; visitors book and ask the chatbot; the AI employees find leads, write, build and keep the ledger and brief up to date.

## Class diagram

![Class diagram](diagrams/png/08-class-diagram.png)

The main modules as classes: every employee has an id, title, kit and KPIs and a run(task) method; the worker runs employees and updates tasks; tasks are synced to the ledger; employees produce outputs for leads; a lead becomes a workspace with a client account, whose profile and two-step secret use the Crypto and Totp modules; the worker and the API write to the Audit module.

## Sequence diagram: login (with MFA and failures)

![Sequence diagram: login (with MFA and failures)](diagrams/png/09-seq-login.png)

Lockout and per-address limits are checked first; a wrong password is counted and audited; a right password with two-step login on returns a 5-minute signed ticket; the session cookie is issued only after a correct, unused code.

## Sequence diagram: task assignment

![Sequence diagram: task assignment](diagrams/png/10-seq-task-assignment.png)

From the Assign page to the database, the ledger and the worker; Mara creates sub-tasks or a specialist runs the task; status changes go to the database and the ledger; the board polls every 5 seconds.

## Sequence diagram: chat with the Project Manager

![Sequence diagram: chat with the Project Manager](diagrams/png/11-seq-chat-pm.png)

The question is stored encrypted; the model gets tools, not data; each tool runs a database query; the answer is built only from tool results; a task can be created from the chat.

## Sequence diagram: proposal approval and sending

![Sequence diagram: proposal approval and sending](diagrams/png/12-seq-proposal-send.png)

Drafts wait in Approvals; approval is audited; in demo mode the email is held; live, the send needs two confirmations and passes content checks before the mail service delivers it; Send all approved queues every approved email and sends within the daily limit; replies come back as tasks for Janis.

## Sequence diagram: daily email report

![Sequence diagram: daily email report](diagrams/png/13-seq-daily-email.png)

A timer checks every minute; once it is past 08:00 in Riga and no attempt was made today, the brief is built from the database and sent to the Boss.

## Activity diagram: from a lead to a client

![Activity diagram: from a lead to a client](diagrams/png/14-activity-lead-to-client.png)

The decisions in the lead flow: independent, contactable and new; a need with evidence; the Boss's approval; demo mode or live; a reply or a follow-up after 3 days; intake, client login and a published website.

## Component diagram

![Component diagram](diagrams/png/15-component.png)

The code's components and dependencies: frontend pages, the server (routes, auth), the security core (crypto, TOTP, MFA, audit, masking, migration), the workflow modules, the employees, the bridges to Sheets and email, the AI providers and the database driver.

## Deployment diagram

![Deployment diagram](diagrams/png/16-deployment.png)

The developer pushes to GitHub, where CI runs tests, npm audit and gitleaks; the owner deploys manually to the Render web service (Node 22), which holds the secrets in its environment and connects over TLS to Turso, Google Sheets, the mail script, Groq and OpenStreetMap; browsers connect over HTTPS.

## API architecture diagram

![API architecture diagram](diagrams/png/17-api-architecture.png)

The path of a request: security headers, JSON size limit and the audit middleware, then by path to public routes (rate-limited), sign-in routes (lockout, tickets), client routes (own workspace only) or Boss routes behind requireBoss, the guest guard and guest masking, ending in a JSON response without internal details.

## State diagram: task statuses

![State diagram: task statuses](diagrams/png/18-task-status.png)

Queued, In Progress, Completed or Blocked; Retry returns a blocked task to Queued.

## Attack surface

![Attack surface](diagrams/png/20-attack-surface.png)

The entry points an attacker can reach and the untrusted inputs, used by the threat model.

# Role and permission matrix (who can see and do what)

| Resource or action | Owner | Guest | Client | Visitor | AI employees |
|---|---|---|---|---|---|
| Employees, tasks, board, reports | read, write | read, try | none | none | own tasks |
| Assign tasks, chat with Mara and employees | yes | yes | no | no | Mara: sub-tasks |
| Leads: names and needs | read, write | read | none | none | read, write |
| Leads: emails and phones | full | masked | none | none | full |
| Outputs: approve, edit, reject | yes | yes (demo mode) | no | no | draft only |
| Send to businesses | yes, confirmed twice, live | no | no | no | no |
| Demo mode, logins, MFA, reset, Start fresh, delete | yes | no | no | no | no |
| Workspaces of all clients | yes | demo client only | own only | no | assigned tasks |
| Bookings | all | all (masked) | own site | create own | no |
| Audit log | read | read (IPs masked) | no | no | no |
| Public websites, booking form, chatbot | yes | yes | yes | yes | Rita answers |

# Database schema

SQLite (libSQL), hosted on Turso. Types are SQLite storage classes; dates are ISO 8601 text in UTC.

## `audit_log`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `at` | TEXT |  NOT NULL |  |
| `actor` | TEXT |  NOT NULL |  |
| `role` | TEXT |  |  |
| `action` | TEXT |  NOT NULL |  |
| `target` | TEXT |  |  |
| `ok` | INTEGER |  NOT NULL |  |
| `ip` | TEXT |  |  |

## `bookings`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `client_slug` | TEXT |  NOT NULL |  |
| `name` | TEXT |  |  |
| `contact` | TEXT |  |  |
| `when_text` | TEXT |  |  |
| `party_size` | TEXT |  |  |
| `message` | TEXT |  |  |
| `source` | TEXT |  |  |
| `created_at` | TEXT |  NOT NULL |  |
| `date` | TEXT |  |  |
| `time` | TEXT |  |  |
| `guests` | INTEGER |  |  |
| `email` | TEXT |  |  |
| `phone` | TEXT |  |  |
| `status` | TEXT |  NOT NULL |  |
| `ref` | TEXT |  |  |
| `token` | TEXT |  |  |
| `guest_token` | TEXT |  |  |
| `decided_at` | TEXT |  |  |
| `decided_by` | TEXT |  |  |
| `note` | TEXT |  |  |
| `notify_error` | TEXT |  |  |

## `business_details`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `lead_id` | INTEGER | PK |  |
| `data` | TEXT |  NOT NULL |  |
| `updated_at` | TEXT |  NOT NULL |  |

## `chat_messages`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `thread` | TEXT |  NOT NULL |  |
| `role` | TEXT |  NOT NULL |  |
| `content` | TEXT |  NOT NULL | AES-256-GCM |
| `created_at` | TEXT |  NOT NULL |  |

## `client_accounts`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `workspace_id` | INTEGER |  NOT NULL |  |
| `username` | TEXT |  NOT NULL |  |
| `pass_hash` | TEXT |  NOT NULL | scrypt hash |
| `pass_salt` | TEXT |  NOT NULL |  |
| `disabled` | INTEGER |  NOT NULL |  |
| `created_at` | TEXT |  NOT NULL |  |
| `last_login` | TEXT |  |  |
| `email` | TEXT |  |  |
| `profile` | TEXT |  | AES-256-GCM |
| `mfa` | TEXT |  | AES-256-GCM |

## `email_log`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `kind` | TEXT |  NOT NULL |  |
| `to_addr` | TEXT |  NOT NULL |  |
| `subject` | TEXT |  NOT NULL |  |
| `provider` | TEXT |  |  |
| `status` | TEXT |  NOT NULL |  |
| `error` | TEXT |  |  |
| `ref` | TEXT |  |  |
| `created_at` | TEXT |  NOT NULL |  |

## `files`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `path` | TEXT | PK |  |
| `content` | TEXT |  NOT NULL |  |
| `updated_at` | TEXT |  NOT NULL |  |

## `leads`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `name` | TEXT |  NOT NULL |  |
| `category` | TEXT |  |  |
| `address` | TEXT |  |  |
| `district` | TEXT |  |  |
| `phone` | TEXT |  |  |
| `email` | TEXT |  |  |
| `website` | TEXT |  |  |
| `instagram` | TEXT |  |  |
| `facebook` | TEXT |  |  |
| `lat` | REAL |  |  |
| `lon` | REAL |  |  |
| `source` | TEXT |  NOT NULL |  |
| `source_ref` | TEXT |  |  |
| `missing` | TEXT |  |  |
| `status` | TEXT |  NOT NULL |  |
| `notes` | TEXT |  |  |
| `found_by_task` | TEXT |  |  |
| `created_at` | TEXT |  NOT NULL |  |
| `updated_at` | TEXT |  NOT NULL |  |
| `need` | TEXT |  |  |
| `score` | TEXT |  |  |
| `evidence` | TEXT |  |  |
| `checked_at` | TEXT |  |  |
| `hours` | TEXT |  |  |
| `details` | TEXT |  |  |
| `city` | TEXT |  |  |

## `media`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `kind` | TEXT |  NOT NULL |  |
| `role` | TEXT |  |  |
| `ref` | TEXT |  |  |
| `lead_id` | INTEGER |  |  |
| `group_key` | TEXT |  |  |
| `mime` | TEXT |  |  |
| `data` | TEXT |  |  |
| `url` | TEXT |  |  |
| `alt` | TEXT |  |  |
| `source` | TEXT |  |  |
| `licence` | TEXT |  |  |
| `focus` | TEXT |  |  |
| `created_at` | TEXT |  NOT NULL |  |
| `token` | TEXT |  |  |

## `orders`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `client_slug` | TEXT |  NOT NULL |  |
| `number` | TEXT |  NOT NULL |  |
| `items` | TEXT |  NOT NULL |  |
| `total` | REAL |  NOT NULL |  |
| `place` | TEXT |  |  |
| `table_no` | TEXT |  |  |
| `name` | TEXT |  |  |
| `contact` | TEXT |  |  |
| `note` | TEXT |  |  |
| `status` | TEXT |  NOT NULL |  |
| `created_at` | TEXT |  NOT NULL |  |

## `outputs`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `task_id` | TEXT |  |  |
| `agent` | TEXT |  NOT NULL |  |
| `kind` | TEXT |  NOT NULL |  |
| `title` | TEXT |  NOT NULL |  |
| `platform` | TEXT |  |  |
| `body` | TEXT |  |  |
| `path` | TEXT |  |  |
| `lead_id` | INTEGER |  |  |
| `client_slug` | TEXT |  |  |
| `status` | TEXT |  NOT NULL |  |
| `boss_comment` | TEXT |  |  |
| `created_at` | TEXT |  NOT NULL |  |
| `approved_at` | TEXT |  |  |
| `published_at` | TEXT |  |  |
| `edited_at` | TEXT |  |  |

## `project_leads`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `project_id` | INTEGER | PK |  |
| `lead_id` | INTEGER | PK |  |
| `added_at` | TEXT |  NOT NULL |  |

## `project_log`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `project_id` | INTEGER |  NOT NULL |  |
| `at` | TEXT |  NOT NULL |  |
| `actor` | TEXT |  NOT NULL |  |
| `note` | TEXT |  NOT NULL |  |

## `projects`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `task_id` | TEXT |  |  |
| `title` | TEXT |  NOT NULL |  |
| `wanted` | INTEGER |  |  |
| `status` | TEXT |  NOT NULL |  |
| `created_at` | TEXT |  NOT NULL |  |
| `updated_at` | TEXT |  NOT NULL |  |

## `received_messages`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `message_id` | TEXT | PK |  |
| `thread_id` | TEXT |  |  |
| `lead_id` | INTEGER |  NOT NULL |  |
| `from_addr` | TEXT |  |  |
| `body` | TEXT |  |  |
| `test` | INTEGER |  NOT NULL |  |
| `task_id` | TEXT |  |  |
| `received_at` | TEXT |  NOT NULL |  |

## `send_queue`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `output_id` | INTEGER | PK |  |
| `queued_at` | TEXT |  NOT NULL |  |
| `status` | TEXT |  NOT NULL |  |
| `note` | TEXT |  |  |
| `done_at` | TEXT |  |  |

## `sent_messages`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `output_id` | INTEGER |  NOT NULL |  |
| `lead_id` | INTEGER |  NOT NULL |  |
| `to_addr` | TEXT |  NOT NULL |  |
| `thread_id` | TEXT |  |  |
| `message_id` | TEXT |  |  |
| `test` | INTEGER |  NOT NULL |  |
| `sent_at` | TEXT |  NOT NULL |  |

## `settings`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `key` | TEXT | PK |  |
| `value` | TEXT |  |  |

## `task_events`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `task_id` | TEXT |  NOT NULL |  |
| `at` | TEXT |  NOT NULL |  |
| `actor` | TEXT |  NOT NULL |  |
| `from_status` | TEXT |  |  |
| `to_status` | TEXT |  |  |
| `note` | TEXT |  |  |

## `tasks`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `task_id` | TEXT |  |  |
| `title` | TEXT |  NOT NULL |  |
| `description` | TEXT |  NOT NULL |  |
| `assigned_by` | TEXT |  NOT NULL |  |
| `agent` | TEXT |  NOT NULL |  |
| `priority` | TEXT |  NOT NULL |  |
| `status` | TEXT |  NOT NULL |  |
| `deadline` | TEXT |  |  |
| `parent_task_id` | TEXT |  |  |
| `output_link` | TEXT |  |  |
| `output_summary` | TEXT |  |  |
| `blocked_reason` | TEXT |  |  |
| `created_at` | TEXT |  NOT NULL |  |
| `started_at` | TEXT |  |  |
| `completed_at` | TEXT |  |  |
| `updated_at` | TEXT |  NOT NULL |  |
| `sheet_synced_at` | TEXT |  |  |
| `sheet_error` | TEXT |  |  |
| `lead_id` | INTEGER |  |  |
| `project_id` | INTEGER |  |  |

## `workspace_messages`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `workspace_id` | INTEGER |  NOT NULL |  |
| `who` | TEXT |  NOT NULL |  |
| `text` | TEXT |  NOT NULL | AES-256-GCM |
| `at` | TEXT |  NOT NULL |  |
| `audience` | TEXT |  NOT NULL |  |

## `workspaces`

| Field | Type | Key / constraint | Protection |
|---|---|---|---|
| `id` | INTEGER | PK |  |
| `lead_id` | INTEGER |  NOT NULL |  |
| `title` | TEXT |  NOT NULL |  |
| `status` | TEXT |  NOT NULL |  |
| `deliverables` | TEXT |  |  |
| `wishes` | TEXT |  |  |
| `plan` | TEXT |  |  |
| `extra` | TEXT |  |  |
| `site_output_id` | INTEGER |  |  |
| `handoff` | TEXT |  |  |
| `created_at` | TEXT |  NOT NULL |  |
| `updated_at` | TEXT |  NOT NULL |  |

# Google Sheet ledger structure

| Column | Header | Source |
|---|---|---|
| A | Task ID | `tasks.task_id` |
| B | Timestamp | `tasks.created_at` |
| C | Assigned By | `tasks.assigned_by` |
| D | Agent Name | `tasks.agent` |
| E | Task Description | `tasks.title` and description |
| F | Priority | `tasks.priority` (Low, Medium, High, Urgent) |
| G | Status | `tasks.status` (Queued, In Progress, Blocked, Completed) |
| H | Output / Result Link | `tasks.output_link` |
| I | Completion Time | `tasks.completed_at` |
| J | Deadline | `tasks.deadline` |
| K | Blocked Reason | `tasks.blocked_reason` |
| L | Updated At | `tasks.updated_at` |

Columns A to I are the nine the assignment requires, in its order. One row per task; the row is found by Task ID and updated in place on every status change. `tasks.sheet_synced_at` and `sheet_error` record the sync state so failed rows are retried.
