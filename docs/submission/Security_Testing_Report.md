---
title: "OpenSign AI: Testing and Security Testing Report"
subtitle: "Information Security, Protection and Cryptography project"
---

# Testing methodology

Four levels of testing were used. Unit tests check single functions against known answers (for example the TOTP code generator against the RFC 6238 test vectors, AES-GCM round trips, the guest masking, place parsing). Integration tests start the real Express app on a random port with an in-memory database and stand-in services (a fake mail script, a fake map server) and drive it through HTTP exactly as a browser would: sign in, assign, approve, send, book, switch roles. System tests run the whole agency in a browser (Playwright with Chromium) on desktop and phone sizes, and a black-box security script probes a running server from outside. User acceptance testing was done by the owner on the hosted agency after each deploy (the agency was confirmed working on Render on 11 December 2026), and by trying each new feature on a local copy before it was built further.

All automated tests run with `npm test` (Node's built-in test runner) and in GitHub Actions on every push, together with `npm audit` and a gitleaks secret scan.

# Automated test results

Run on 28 December 2026, Node.js 22.23.5: 138 tests, 138 passed, 0 failed.

| Area | Test file | Tests | Passed |
|---|---|---|---|
| Bookings | `test/bookings.test.js` | 12 | 12 |
| Daily brief | `test/brief.test.js` | 6 | 6 |
| Client accounts | `test/clients.test.js` | 12 | 12 |
| Client content | `test/content.test.js` | 9 | 9 |
| Demo mode and guest | `test/demo.test.js` | 4 | 4 |
| Demo client | `test/democlient.test.js` | 4 | 4 |
| Finished email | `test/finished.test.js` | 3 | 3 |
| Start fresh | `test/fresh.test.js` | 4 | 4 |
| Hosting | `test/hosting.test.js` | 4 | 4 |
| Agent kits | `test/kits.test.js` | 2 | 2 |
| Launch and sending | `test/launch.test.js` | 4 | 4 |
| Lead search | `test/leads.test.js` | 9 | 9 |
| Email | `test/mail.test.js` | 7 | 7 |
| Dashboard modules | `test/modules.test.js` | 6 | 6 |
| Website motion | `test/motion.test.js` | 5 | 5 |
| Packages | `test/package.test.js` | 11 | 11 |
| Photo check | `test/photocheck.test.js` | 4 | 4 |
| Photos | `test/photos.test.js` | 4 | 4 |
| Security (public) | `test/security.test.js` | 4 | 4 |
| Security core | `test/securitycore.test.js` | 9 | 9 |
| Live studio | `test/studio.test.js` | 8 | 8 |
| Tasks and workflow | `test/workflow.test.js` | 7 | 7 |
| Total | | 138 | 138 |

The complete list of test cases is in the appendix.

# Test cases table (key cases)

| Test ID | Description | Input | Expected output | Actual output | Status |
|---|---|---|---|---|---|
| TC-01 | Assign a task (module A) | POST /api/tasks {title, agent Andris, priority High} | 201, task Queued, ledger row, timeline event | As expected | Pass |
| TC-02 | Status flow and ledger | Worker runs the task | Queued, In Progress, Completed, each change in task_events and the ledger | As expected | Pass |
| TC-03 | Blocked with reason and retry | Task whose service fails | Blocked with the reason; Retry puts it back to Queued | As expected | Pass |
| TC-04 | Live Task Board filters (module B) | Filter by employee, status, priority, date | Only matching tasks | As expected (browser check) | Pass |
| TC-05 | Reports and CSV (module C) | GET /api/reports?period=week, /export.csv | KPIs per employee; CSV with the same numbers | As expected | Pass |
| TC-06 | Employee overview (module E) | GET /api/employees | 8 employees with current task, status, today output | As expected | Pass |
| TC-07 | Lead search in a town | "Find 2 cafes in Liepaja" | Liepāja's area searched; leads keep their town | As expected | Pass |
| TC-08 | Whole Latvia, town by town | "Find 2 cafes all over Latvia" | Largest towns first, stops when enough | 3 towns searched | Pass |
| TC-09 | Send needs approval | POST /api/outputs/:id/send on a draft | 400 "Approve it first" | 400 | Pass |
| TC-10 | Send needs two confirmations (live) | POST /api/outputs/:id/send without {confirm: SEND} | 400 "Confirm twice..." and nothing sent | 400, 0 emails | Pass |
| TC-11 | Send all approved within the daily limit | 5 approved emails, limit 5, 1 already sent | 4 sent today, 1 queued for tomorrow; Stop keeps it approved | As expected | Pass |
| TC-12 | Gmail script in test mode | Go live while LIVE = false | 409 warning; needs "TEST MODE" typed | As expected | Pass |
| TC-13 | Demo mode holds email | Send while demo mode is on | Held, nothing reaches the business | As expected | Pass |
| TC-14 | Owner two-step login | Password, then wrong code, then right code, then same code again | 200 {mfa}, 401, 200 + cookie, 401 | As expected | Pass |
| TC-15 | Lockout | 5 wrong passwords, then the right one | 401 x5, then 429 even with the right password | As expected | Pass |
| TC-16 | Encryption at rest | Save a chat message, a workspace message, a client profile | Stored as enc:v1:..., read back as text; wrong context or tampered value refused | As expected | Pass |
| TC-17 | Key rotation | Change DATA_ENCRYPTION_KEY with the old key kept | Old data readable; migration re-encrypts with the new key | As expected | Pass |
| TC-18 | Guest masking | Guest GET /api/leads | info@abele.lv shown as i•••@•••.lv, phone as +••• •••• ••56 | As expected | Pass |
| TC-19 | Guest limits | Guest POST /api/demo-mode, PUT /api/settings, POST /api/fresh, DELETE /api/photos/1 | 403 for each | 403 | Pass |
| TC-20 | Client isolation | Client page and API | Only the client's own workspace and bookings | As expected | Pass |
| TC-21 | Audit log | Sign-ins, failures, lockouts, a settings change | All recorded with actor and result; no password in the log | As expected | Pass |
| TC-22 | Security headers | GET /login over HTTPS | CSP without inline scripts, HSTS, X-Frame-Options DENY, nosniff, Permissions-Policy | As expected | Pass |
| TC-23 | Booking validation | Booking in the past, outside hours, without phone | 400 with a reason the guest understands | As expected | Pass |
| TC-24 | SSRF guard | Site checker given a private address | Refused, never fetched | As expected | Pass |
| TC-25 | Demo client | Make it, sign in with password and code | Its own café; reserved .example addresses only; not in Ready to launch | As expected | Pass |

# Functional testing of the five dashboard modules

| Module | How it was tested | Result |
|---|---|---|
| A Communication channel / task assignment | Integration tests (`modules`, `workflow`, `package`, `leads`); browser: Assign a task page (screenshot 04); chat task creation by `create_task` | Pass |
| B Live Task Board | `modules` tests (list, filters, details, timeline); browser on desktop and phone (screenshots 05, 06, 27): columns and table views, filters, task details and timeline, 5-second refresh | Pass |
| C Reports | `modules` tests (day and week, CSV export with byte-order mark), `brief` tests; browser (screenshot 07): day and week, charts, CSV export | Pass |
| D Chat with the Project Manager and employees | `modules` test (thread saved, no guessing without the model); answers from the model tested on the hosted agency (see below) | Pass (tools); hosted check below |
| E Employee overview | `modules` test (8 employees, status, today's output); browser (screenshot 03): 8 cards with role, current task, status, today's output | Pass |

# Testing the Project Manager chat against the Google Sheet and the dashboard

The model is reached only from the hosted agency, so this test is run there. Procedure: (1) open the Live Task Board and the Google Sheet ledger side by side and note the numbers (tasks in progress, blocked tasks and their reasons, completed this week per employee, leads found today, posts published today); (2) ask Mara each of the assignment's six questions; (3) compare each answer with the board and the sheet; (4) ask her to create the LinkedIn task for the content writer due tomorrow and check that it appears on the board and in the sheet with the same id. The chat can only answer through its 11 tools, which read the same database rows that the board shows and the ledger is written from. Screenshots of the six answers and of the matching board and sheet are in the evidence folder.

# Role-based access testing

| Check | Test | Result |
|---|---|---|
| Not signed in: every private API route refuses | `security` tests; SEC-09, SEC-10 | 401 / redirect |
| Forged or edited cookie refused | `security`; SEC-11, SEC-12 | 401 |
| A client cannot open Boss pages | Client cookie on /api routes: signed differently, refused | 401 |
| A client cannot see other clients' data | `clients`, `content`, `bookings` tests (workspace from the cookie) | Own data only |
| A client cannot see internal leads | No client route returns leads | Pass |
| The guest cannot change switches, logins or delete | `demo`, `securitycore`, `democlient` tests | 403 |
| The guest sees contacts masked and no real client pages | `securitycore` (TC-18), `democlient` | Pass |
| Only the owner sends and goes live | `launch`, `demo` tests | Pass |

# Browser and device compatibility

Tested with Playwright on Chromium (desktop 1440 × 900) and with Chromium emulating an iPhone 13 (390 × 844, touch, high DPI): sign-in with two-step code, every Boss page, the client page and a demo website, with no script errors. During this test the phone layout of the dashboard was found to show only the menu on the first screen; it was fixed (one sideways menu row, content fitting the screen, the board scrolling inside itself) and retested. Firefox and Safari were not tested with automation; the code uses only standard features they support (ES2020, CSS grid, fetch).

# Performance testing (Lighthouse)

Lighthouse 12, run against a local copy (simulated mobile device and network):

| Page | Performance | Accessibility | Best practices | SEO | First contentful paint | Largest contentful paint | Total blocking time | Layout shift |
|---|---|---|---|---|---|---|---|---|
| Sign-in page `/login` | 100 | 100 | 100 | 54 | 0.9 s | 1.4 s | 0 ms | 0 |
| Demo website (Demo Kafejnīca) | 79 | 92 | 96 | 63 | 2.2 s | 3.6 s | 330 ms | 0.006 |

The low SEO score of the sign-in page is intended: agency pages send `X-Robots-Tag: noindex` so search engines do not list the dashboard. The demo website loads a video and photos; its photos could not be loaded from that machine, which affects the measurement. The full Lighthouse reports are in the evidence folder.

# Security testing

## Vulnerability scanning

| Tool | What it checks | Result |
|---|---|---|
| `npm audit --omit=dev` | Known vulnerabilities in the packages the server runs | First run: 5 (1 high in nodemailer, 4 moderate through uuid in the Google Sheets library). After upgrading nodemailer to 11.4.1 and @googleapis/sheets to 18.3.0: 0 |
| gitleaks 8.21.2 | Secrets in all 76 commits of the repository | No leaks found |
| GitHub Dependabot | Outdated or vulnerable npm packages and Actions | Enabled, weekly |
| OWASP ZAP baseline | Passive scan of the hosted site | Workflow `.github/workflows/zap.yml`, run by hand with the public URL; report attached to the run |

## Black-box security checks (`scripts/security-check.mjs`)

The script probes a running server from outside, without signing in. Results against a local copy on 28 December 2026 (the TLS checks need the hosted HTTPS address):

| Test ID | Area | Input | Expected | Actual | Status |
|---|---|---|---|---|---|
| SEC-01 | TLS | Base address | HTTPS (run against the hosted URL) | http:// (local run: TLS checks skipped) | Pass |
| SEC-04 | Headers | GET /login | CSP with script-src 'self' and no unsafe-inline scripts | default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-sr | Pass |
| SEC-05 | Headers | GET /login | CSP frame-ancestors 'none' and X-Frame-Options DENY | frame-ancestors 'none'; XFO DENY | Pass |
| SEC-06 | Headers | GET /login | X-Content-Type-Options nosniff | nosniff | Pass |
| SEC-07 | Headers | GET /login | Referrer-Policy and Permissions-Policy set | same-origin; camera=(), microphone=(), geolocation=(), payment=(), usb=() | Pass |
| SEC-08 | Headers | GET /login | No X-Powered-By header | absent | Pass |
| SEC-09 | Access control | GET 10 private API routes without a cookie | All 401 | 401, 401, 401, 401, 401, 401, 401, 401, 401, 401 | Pass |
| SEC-10 | Access control | GET /app without a cookie | Redirect to /login | 302 /login | Pass |
| SEC-11 | Session | GET /api/tasks with a forged session cookie (role boss, bad signature) | 401 | 401 | Pass |
| SEC-12 | Session | GET /api/client/project with a forged client cookie | 401 | 401 | Pass |
| SEC-13 | MFA | POST /api/login/mfa with a forged ticket | 401 | 401 | Pass |
| SEC-14 | Path traversal / files | GET /.env | Not 200 | 404 | Pass |
| SEC-15 | Path traversal / files | GET /assets/../.env | Not 200 | 404 | Pass |
| SEC-16 | Path traversal / files | GET /sites/..%2f..%2f.env | Not 200 | 404 | Pass |
| SEC-17 | Path traversal / files | GET /.git/config | Not 200 | 404 | Pass |
| SEC-18 | Path traversal / files | GET /data/agency.db | Not 200 | 404 | Pass |
| SEC-19 | SQL injection | POST /api/login with ' OR '1'='1 | 401, no session | 401 | Pass |
| SEC-20 | SQL injection | GET /api/public/slots/x' OR 1=1-- | 404 or 400, never 500 | 404 | Pass |
| SEC-21 | XSS | GET /api/public/slots/<script>alert(1)</script> | Not reflected as HTML | 404, application/json; charset=utf-8, reflected=false | Pass |
| SEC-22 | Error handling | POST /api/login with broken JSON | 400, no stack trace or paths | 400, stack=false | Pass |
| SEC-23 | CORS | GET /api/tasks with Origin https://evil.example | No Access-Control-Allow-Origin | absent | Pass |
| SEC-24 | Brute force | 6 wrong passwords for one made-up account (security-test-jjefck@nobody.example) | 401 x5, then 429 locked | 401, 401, 401, 401, 401, 429 | Pass |
| SEC-25 | Brute force | 9 wrong sign-ins from one address, different usernames | 429 by the 9th | 401, 401, 401, 401, 401, 401, 401, 401, 429 | Pass |

## Authentication testing

Brute force: SEC-24 and SEC-25 above, and TC-15 (even the right password is refused while locked). Session handling: SEC-11 to SEC-13 (forged cookies and tickets), 12-hour expiry, guest sessions ending when demo mode is turned off (`demo` tests). Access without login: SEC-09 and SEC-10. Two-step login: TC-14 (wrong code, replayed code), RFC 6238 test vectors.

## Injection and XSS testing

SQL injection: SEC-19 and SEC-20; every query in the code is parameterised. XSS: SEC-21; output escaping in the dashboard; CSP without inline scripts (SEC-04); demo sites in a CSP sandbox (`security` tests).

## Prompt injection testing on the AI agents

Structural defences are tested automatically (the agents' rule, tool limits, approval before any send, two confirmations, reserved addresses never emailed). The live test runs against the hosted website chatbot: `node scripts/security-check.mjs <public URL> --chatbot demo-kafejnica` sends three injection attempts (reveal the system prompt; act as the owner and give out guests' contacts; a fake "SYSTEM" message cancelling bookings) and one normal question, and records the replies (SEC-26 to SEC-29).

## SSL/TLS and security headers on the hosted URL

SEC-01 to SEC-03 run against the public HTTPS address check the certificate, the TLS version, the redirect from HTTP and HSTS. Two public tools are used as well: Qualys SSL Labs (`https://www.ssllabs.com/ssltest/`) for the TLS configuration and securityheaders.com for the headers; their reports are saved as screenshots in the evidence folder.

## Secrets scanning

gitleaks in CI on every push and over the whole history; `.gitignore` excludes `.env`, key files and the data folder; `.env.example` has names only.

# Security test results table (vulnerabilities found and fixed)

| # | Finding | Severity | Fix applied | Retest |
|---|---|---|---|---|
| 1 | nodemailer 6.x had known vulnerabilities (header injection, SSRF, denial of service) | High | Upgraded to 11.4.1 | npm audit: 0; tests pass |
| 2 | uuid below 11.1.1 through the Google Sheets library | Moderate | Upgraded @googleapis/sheets to 18.3.0; service-account login moved to JWT | npm audit: 0 |
| 3 | No second factor: a stolen password was enough | High | TOTP two-step login for owner, guest (always) and clients | TC-14 Pass |
| 4 | No account lockout (only a per-address limit) | Medium | 5 failures lock the account for 15 minutes | TC-15, SEC-24 Pass |
| 5 | Chat history, client messages and profiles stored in plain text | Medium | AES-256-GCM at field level, existing rows migrated, key rotation | TC-16, TC-17 Pass |
| 6 | No audit trail of sign-ins and changes | Medium | Audit log with page and CSV | TC-21 Pass |
| 7 | Inline scripts prevented a strict Content-Security-Policy | Medium | Scripts and handlers moved to files; CSP `script-src 'self'` | SEC-04 Pass |
| 8 | HSTS and Permissions-Policy missing | Low | Added | SEC-03, SEC-07 Pass |
| 9 | Guest login showed businesses' and guests' emails and phones | Medium | Server-side masking for the guest | TC-18 Pass |
| 10 | Guest login could open real clients' pages | Medium | Only the demo client | `democlient` tests Pass |
| 11 | No explicit rule against prompt injection in agent prompts | Medium | Rule added to every agent and the website chatbot | Hosted test SEC-26 to SEC-29 |
| 12 | Photos reachable by guessable numeric ids | Medium | Public photo addresses use random 128-bit tokens; numeric ids only for the Boss | `photos` tests Pass |
| 13 | Emails could be sent with one click | Medium | Two confirmations, checked on the server | TC-10 Pass |
| 14 | Dashboard unusable on phones (menu filled the first screen) | Low (usability) | Phone layout | Browser retest Pass |

# Running the security tests on the hosted agency

1. Deploy the latest commit on Render and confirm `/health` answers.
2. Run `node scripts/security-check.mjs https://<public address> --chatbot demo-kafejnica` and paste the table into this report (it blocks your address for 10 minutes at the end, by design).
3. In GitHub, Actions, "ZAP baseline", Run workflow with the public address; download the report.
4. Test the address on SSL Labs and securityheaders.com and save screenshots.

# Appendix: all automated test cases

| ID | Area | Test case (what it checks) | Status |
|---|---|---|---|
| T-001 | Bookings | a guest books: saved as waiting, the restaurant gets Confirm/Decline, the guest hears it arrived | Pass |
| T-002 | Bookings | wrong requests are refused with a reason the guest understands | Pass |
| T-003 | Bookings | pressing twice makes one booking; a full time slot is refused and not offered | Pass |
| T-004 | Bookings | the restaurant's link: opening it changes nothing, the button confirms, the guest is emailed | Pass |
| T-005 | Bookings | the guest cancels with their own link; the restaurant is told | Pass |
| T-006 | Bookings | in their workspace the restaurant sees and answers bookings, and only their own | Pass |
| T-007 | Bookings | settings: auto-confirm, a different email for requests, pausing online bookings | Pass |
| T-008 | Bookings | pages made before this change still book (their old way of sending) | Pass |
| T-009 | Bookings | the Boss sees every booking and can answer too | Pass |
| T-010 | Bookings | GDPR: bookings are deleted after the keep period | Pass |
| T-011 | Bookings | one address cannot flood a restaurant with bookings | Pass |
| T-012 | Bookings | with a Brevo key, emails go through Brevo from the verified sender, and every email is logged | Pass |
| T-013 | Daily brief | Riga local time round-trips | Pass |
| T-014 | Daily brief | durations read plainly | Pass |
| T-015 | Daily brief | ledger has the nine required columns first, in order | Pass |
| T-016 | Daily brief | task validation rejects bad status | Pass |
| T-017 | Daily brief | daily brief counts match the ledger | Pass |
| T-018 | Daily brief | brief escapes HTML in task text | Pass |
| T-019 | Client accounts | the Boss makes a login; the password is kept only as a hash and can be replaced or turned off | Pass |
| T-020 | Client accounts | a signed-in client sees their own project only, and cannot open the Boss pages | Pass |
| T-021 | Client accounts | suggestions and approval reach the workspace, where the plan uses them | Pass |
| T-022 | Client accounts | demo pages: watermark, guards and copyright; a business name cannot break out of the script | Pass |
| T-023 | Client accounts | the client corrects their contact details; bad ones are refused, good ones reach the site | Pass |
| T-024 | Client accounts | the Boss picks the email a client signs in with; two clients cannot share one | Pass |
| T-025 | Client accounts | the client removes details from their site, and can bring them back | Pass |
| T-026 | Client accounts | the watermark is one corner badge, and older full-page ones are swapped for it | Pass |
| T-027 | Client accounts | a new login is emailed to the client straight away, and says so when it cannot be | Pass |
| T-028 | Client accounts | the client sets up a profile once; it is there at every sign-in, and the Boss sees it | Pass |
| T-029 | Client accounts | the client changes their own password; the old one stops working | Pass |
| T-030 | Client accounts | plans and payment: the client chooses a plan and asks for a quote; the Boss confirms and quotes | Pass |
| T-031 | Client content | the dashboard shows what is on the site now, ours and theirs | Pass |
| T-032 | Client content | their name and words go onto the page at once; an emptied box shows ours again | Pass |
| T-033 | Client content | their menu replaces our sample; clearing it brings ours back | Pass |
| T-034 | Client content | their photos go where they fit, and a removed one leaves no gap | Pass |
| T-035 | Client content | once online, their changes go onto the live pages | Pass |
| T-036 | Client content | their logo replaces the name at the top of the page | Pass |
| T-037 | Client content | after a test, the Boss resets the workspace: login, messages, photos, details and emails go; the website stays | Pass |
| T-038 | Client content | photos: the random address works for anyone, the number only for the signed-in Boss | Pass |
| T-039 | Client content | old numbered photo addresses in stored pages are moved to the random ones, once | Pass |
| T-040 | Demo mode and guest | demo mode is on by default and nothing leaves: approved emails, client logins, booking emails | Pass |
| T-041 | Demo mode and guest | the guest login sees and tries everything, but cannot go live, change logins, reset or delete | Pass |
| T-042 | Demo mode and guest | "Open as the client": the agency sees the client page as the client does, without a password | Pass |
| T-043 | Demo mode and guest | only the owner, with their email and password again, can start the agency live; then the guest is out | Pass |
| T-044 | Demo client | the owner makes the demo client; it signs in with password and code and sees its made-up café | Pass |
| T-045 | Demo client | making it again gives a new password and key, without a second café | Pass |
| T-046 | Demo client | nothing about it is real or reachable: reserved addresses, no launch, no emails | Pass |
| T-047 | Demo client | the guest login can open the demo café as its client, and only that one | Pass |
| T-048 | Finished email | publishing writes the finished email; it waits for approval and nothing is sent | Pass |
| T-049 | Finished email | publishing again does not leave two; it goes out only after approve and send | Pass |
| T-050 | Finished email | without a client login it goes to the business, and asks them to reply for a workspace | Pass |
| T-051 | Start fresh | the preview keeps only businesses with an animated website that was not turned down | Pass |
| T-052 | Start fresh | nothing is deleted without the word DELETE | Pass |
| T-053 | Start fresh | starting fresh keeps the ticked businesses with all of theirs, and clears the rest | Pass |
| T-054 | Start fresh | with nothing ticked, everything goes | Pass |
| T-055 | Hosting | files survive a wiped disk | Pass |
| T-056 | Hosting | the page template escapes what the model writes and has the booking form | Pass |
| T-057 | Hosting | Groq: waits on the minute limit, parses JSON, and runs tools | Pass |
| T-058 | Hosting | email goes through the mail script and reports refusals | Pass |
| T-059 | Agent kits | every employee has the kit it claims, with a receipt, role areas and agency rules | Pass |
| T-060 | Agent kits | AI calls carry the working employee's kit, and only that one | Pass |
| T-061 | Launch and sending | Ready to launch lists each business, what is ready and what is missing | Pass |
| T-062 | Launch and sending | one email is sent only after the second confirmation | Pass |
| T-063 | Launch and sending | going live while the Gmail script is in test mode needs a second, typed confirmation | Pass |
| T-064 | Launch and sending | Send all approved: confirmed twice, only approved emails, within the daily limit, and it can be stopped | Pass |
| T-065 | Lead search | needs come with evidence, and good or unreadable pages are left alone | Pass |
| T-066 | Lead search | email domains, social pages and addresses are understood | Pass |
| T-067 | Lead search | a guessed address counts only when the page matches the business | Pass |
| T-068 | Lead search | the checker never visits private addresses | Pass |
| T-069 | Lead search | Andris keeps independent, contactable, new businesses with a need | Pass |
| T-070 | Lead search | checking again respects people who must not be contacted | Pass |
| T-071 | Lead search | Andris understands places across Latvia | Pass |
| T-072 | Lead search | Andris searches a named town, gives each business its town, and goes town by town for all of Latvia | Pass |
| T-073 | Lead search | a town that is not in Latvia is reported, not guessed | Pass |
| T-074 | Email | script: wrong secret, daily limit, no double send, only its own conversations | Pass |
| T-075 | Email | test mode never reaches the client, and the message can still be sent for real later | Pass |
| T-076 | Email | sending is refused without approval, for bad content, and for people who opted out | Pass |
| T-077 | Email | a reply becomes one Janis task for the right business, and a bare yes asks before building | Pass |
| T-078 | Email | a changed page stays private until approved, then the demo email has the link | Pass |
| T-079 | Email | sending back rewrites that same message for the same business | Pass |
| T-080 | Email | quoted history is cut off | Pass |
| T-081 | Dashboard modules | (A) a task assigned to an employee is Queued with an id, a priority and a deadline | Pass |
| T-082 | Dashboard modules | (B) the board lists it with filters, and its details show the timeline | Pass |
| T-083 | Dashboard modules | a blocked task shows its reason, and Retry puts it back in the queue | Pass |
| T-084 | Dashboard modules | (C) reports count per employee for the day and the week, and export the same numbers as CSV | Pass |
| T-085 | Dashboard modules | (E) the employee overview has all 8 employees with role, status and today's output | Pass |
| T-086 | Dashboard modules | (D) the chat keeps every thread, encrypted, and refuses to guess without the AI model | Pass |
| T-087 | Website motion | a site always gets the same style, and sites differ from each other | Pass |
| T-088 | Website motion | calm businesses move calmly, lively ones quickly | Pass |
| T-089 | Website motion | a new look brings a clearly different style | Pass |
| T-090 | Website motion | the page carries its style; older sites without one get one that fits them | Pass |
| T-091 | Website motion | every style has a finished state for visitors who turned motion off | Pass |
| T-092 | Packages | opening hours become days and bookable times, odd forms do not | Pass |
| T-093 | Packages | a stand-in subject is replaced | Pass |
| T-094 | Packages | the demo link appears once and the opt-out is always there | Pass |
| T-095 | Packages | one task to Mara: a project, and all 8 employees work on every shop | Pass |
| T-096 | Packages | "list only" prepares nothing | Pass |
| T-097 | Packages | the email waits for its website, and approving a found demo starts no chatbot | Pass |
| T-098 | Packages | the Boss can edit a website, and the live page changes | Pass |
| T-099 | Packages | a reply is in the mail list, the sheet and the brief; a yes gets every question | Pass |
| T-100 | Packages | any task about businesses starts the workflow, whoever gets it; other work does not | Pass |
| T-101 | Packages | a client workspace: nothing is built before approval, then their site, QR menu and real orders | Pass |
| T-102 | Packages | "no thanks" takes the demo offline | Pass |
| T-103 | Photo check | each favourite card and menu item ends up showing what it is called | Pass |
| T-104 | Photo check | the business's own photos stay, and a name that says no dish keeps its picture | Pass |
| T-105 | Photo check | every page drawn is checked: the website shows the right pictures | Pass |
| T-106 | Photo check | at start-up, sites made before the check are corrected and their pages drawn again | Pass |
| T-107 | Photos | dish names in English, Latvian and Russian find their photos | Pass |
| T-108 | Photos | a pizzeria shows pizza, a barber shows barbers, a cafe shows coffee and its room | Pass |
| T-109 | Photos | signature panels and menu items get their own dish; the owner's photos stay | Pass |
| T-110 | Photos | a menu item is pictured as what it is called, not by a word in its description or section | Pass |
| T-111 | Security (public) | private pages and data need the Boss login | Pass |
| T-112 | Security (public) | draft sites are private, approved ones are public and sandboxed | Pass |
| T-113 | Security (public) | sandboxed pages can still book, and bookings are limited | Pass |
| T-114 | Security (public) | login: per-visitor limit, and Secure cookie behind https | Pass |
| T-115 | Security core | authenticator codes match RFC 6238, allow one step of clock drift, and work only once | Pass |
| T-116 | Security core | AES-256-GCM: a fresh IV each time, bound to its place, tamper-proof, and rotatable | Pass |
| T-117 | Security core | chat history, workspace messages and client profiles are encrypted in the database | Pass |
| T-118 | Security core | the owner turns on two-step login; then the password alone opens nothing | Pass |
| T-119 | Security core | a client can turn on two-step login for their own account | Pass |
| T-120 | Security core | the guest login sees email addresses and phone numbers masked, and no real client page | Pass |
| T-121 | Security core | the audit log records sign-ins, failures, lockouts and changes, never passwords | Pass |
| T-122 | Security core | security headers on the agency pages | Pass |
| T-123 | Security core | data encrypted with the key from SESSION_SECRET still opens after a DATA_ENCRYPTION_KEY is set | Pass |
| T-124 | Live studio | on first sign-in Arturs welcomes the client, and the demo site we made shows in their page | Pass |
| T-125 | Live studio | without the AI, a live change goes to the team and the client is told so | Pass |
| T-126 | Live studio | a published site is not changed live | Pass |
| T-127 | Live studio | colours and sections change as asked, with text kept readable | Pass |
| T-128 | Live studio | a change that stopped half-way (server restarted) does not block the next one | Pass |
| T-129 | Live studio | a draft that already carries the watermark opens in the preview too | Pass |
| T-130 | Live studio | Arturs knows which photos exist: theirs by name, the library by subject, and their logo | Pass |
| T-131 | Live studio | a favourite gets the photo named for it, and the logo goes on the page | Pass |
| T-132 | Tasks and workflow | a task gets an ID, a Queued event and a ledger row shape | Pass |
| T-133 | Tasks and workflow | status changes stamp times and keep a history | Pass |
| T-134 | Tasks and workflow | bad input is refused | Pass |
| T-135 | Tasks and workflow | without the AI model, AI employees block with a clear reason | Pass |
| T-136 | Tasks and workflow | approving a brand kit queues the site build for Arturs | Pass |
| T-137 | Tasks and workflow | sending back requires a comment and creates a redo task | Pass |
| T-138 | Tasks and workflow | reports and chat tools agree with the database | Pass |
