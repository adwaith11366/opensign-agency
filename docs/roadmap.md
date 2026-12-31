# OpenSign AI: plan and progress

Last updated 22 December 2026. This file is where the plan lives between work sessions: what is built, what was
decided, what is next, and what the Boss still has to decide or set up.

## How we work

- Talk the plan through first. Nothing is built until the Boss says "start" for that item.
- Every change is tested, pushed to `main`, and listed here.
- Render does not deploy by itself (`autoDeploy: false`). The Boss deploys everything together at the end with
  Manual Deploy → Deploy latest commit (deploy before any real client gets a login or uploads photos).

## Rules agreed

- Emails that wait for the Boss's approval: the first email with the demo website, the follow-up, and the
  "your website is finished" email. Everything else goes out by itself: booking emails to restaurants and
  guests, client login emails, and system messages.
- Agents ask before they improvise: when a photo, fact or detail is missing, Arturs asks the client and changes
  nothing until they answer or upload it.
- The Google Sheet's Company mail tab keeps the full email text (the Boss wants it). Keep the Sheet shared
  with nobody but the Boss (and the agency's service account).
- The client profile has no VAT number.
- Demo mode stays on until all the work is finished. Only the owner (signing in with their own email, BOSS_EMAIL)
  can start the agency live, typing their password again. The professor uses the guest login.

## Built (newest first, all on main)

| Commit | What |
| --- | --- |
| 871ea64 | Security for the coursework: two-step login (TOTP) for owner, guest and clients; AES-256-GCM encryption at rest (chat, workspace messages, client profiles, two-step secrets) with key rotation; account lockout; audit log page; guest sees emails and phones masked; CSP/HSTS headers; CI on GitHub (tests, npm audit, gitleaks) and Dependabot; nodemailer and Sheets library upgraded (npm audit 0) |
| 7e15f16 | Workflow polish: "Hold (demo mode)" button and a "Held, ready" mark in Approvals; a Ready to launch page (each business, what is ready, what is missing); Send all approved after going live, at a steady pace within the daily limit, with Stop; every send to a business is confirmed twice (a yes, then typing SEND); going live checks the Gmail script and, if it is in test mode, asks twice more (typing TEST MODE) |
| 20d0cdb | All of Latvia: Andris searches any Latvian town by name, Riga's districts, or the whole country town by town (largest first); each business keeps its own town; the Leads page filters by town |
| 5e7d54f | Plans and payment, a first version without a payment provider: Starter €10.99, Pro €24.99, Business €59.99 a month and a one-time project by quote; the Boss confirms plans and writes quotes |
| 03e55ff | Clients change their own password |
| fd4ea08 | Motion styles: every website moves in its own way |
| 5b8d131 | Photo check: every favourite card and menu item shows what it is called |
| aefae3e | Demo mode (nothing is sent; emails held and listed), guest login for the professor, owner email login, "Open as the client" |
| 348ec5c | Bookings: checks, restaurant Confirm/Decline by email, guest emails, client Bookings tab and settings, Boss Bookings page, GDPR deletion, Brevo email service |
| 39bd9be | "Your website is finished" email on Publish, waiting in Approvals |
| 9423bda | Privacy: photos at long random addresses; numbered addresses only for the Boss |
| db8227f, ed0361d | Client profile (no VAT) |
| 3fd7c25 | Reset a workspace after testing |
| ac71b6c | Arturs asks before improvising; upload missing photos in the chat; logos on sites |
| 152ad22 | Client "My business" dashboard: name and words, menu, photos, contact details |
| f7adccd | Fix of the client's website preview on Render |
| 4a82131 | Live studio: the client's site in their page, a welcome, live changes by Arturs |
| 161026f, 5e61796 | Client login emailed straight away |
| 9d4733a | Start fresh: clear old work, keep businesses with animated websites |
| dca95db | Email logins, removable details, corner watermark, phone menu |

## Coursework submission (started 28 December 2026)

The Information Security, Protection and Cryptography project (RNU) needs one ZIP with the report (42 sections),
PRD, TRD, security design, threat model, UI/UX, flows, diagrams, implementation plan, security testing report,
source code, demo data, screenshots, a 25-slide PPTX and PDF, a screen recording link, and a credentials document.
Decided: the lecturer uses the real Render site with the guest login (two-step login always on, emails and phones
masked) and a demo client login to a made-up business; no personal or live keys in the ZIP, report, slides or video.
Done: the missing security features (commit 871ea64) and the demo client, Demo Kafejnīca (made in Settings,
Demo client panel; reserved .example addresses, two-step login always on, kept out of Ready to launch). Next: the documents,
diagrams, screenshots, slides and ZIP. Still needed from the user: name, student ID, programme, semester and year,
supervisor, submission date, proof of the lecturer's approval of the proposal; the user records the video, takes
the daily-email screenshots (3 days) and uploads to Google Drive. The AI-usage declaration (section 41) must list
Claude Code truthfully. The agency must stay in demo mode until grading ends, or the guest login stops working.

## Coursework status (31 December 2026)

Written and built (Markdown sources in `docs/submission/`, Word and PDF built with pandoc and LibreOffice): Agency
Proposal, Agency Plan, PRD, TRD, Security and Cryptography Design, Threat Model, UI/UX Design (wireframes and 27
screenshots), Application Flow, System Architecture and Backend Schema (20 diagrams), Implementation Plan, Security
Testing Report, the Final Report (sections 2 to 42, assembled by `docs/submission/report/build_report.py`), the
25-slide presentation with speaker notes (`docs/submission/slides/build_slides.py`), the README, and the ZIP
packaging script (`docs/submission/make_zip.py`). The credentials document and the ZIP's `.env` are kept outside
the repository. A trial ZIP was extracted and run as the lecturer would: 138 tests pass, the demo data opens.

Still needed from the user: name, student ID, programme, semester and academic year, supervisor, submission date
(saved as `docs/submission/report/cover.json`: name, id, programme, supervisor, semester, date), the Render address,
proof of the lecturer's approval of the proposal, the screen recording link, and the hosted-system evidence:
`scripts/security-check.mjs <URL> --chatbot demo-kafejnica`, the ZAP workflow, SSL Labs and securityheaders.com,
screenshots of Mara answering the six questions next to the board and the sheet, the Google Sheet, and the daily
email on three different days.

## Where we stopped (22 December 2026)

All of Latvia and the workflow polish are done (see the table above). Other countries were discussed and parked for later: Spain,
India (Kerala first), Dubai and Qatar. What they need, from the 22 December discussion: places per country,
each business's own language, currency (€, ₹, AED, QAR) and time zone (bookings use local time), photo sets
for local food (dosa, appam, biryani, paella, tapas, mandi, kunafa, karak tea), a check of cold-email rules in
each country, and a warning that OpenStreetMap lists far fewer businesses in India and the Gulf (Google's
business data is the paid alternative). Suggested then: Spanish for Spain, English for Kerala, Dubai and Qatar.

The items below are still open as well.

## Earlier stop (16 December 2026)

Everything above is built, tested (112 tests) and on GitHub. The Boss deploys it all together on Render.
Open, in no particular order; each is talked through before it is built:

1. Workflow polish (proposed, waiting for "start"): the Send button reads "Hold (demo mode)" in demo mode; a
   "Ready to launch" list per business; "Send all approved" after going live; a warning when going live if the
   Gmail script is still in its own test mode (LIVE = false, 5 emails a day).
2. Payments for real: connect Stripe or Wise to the plans (the Boss decides which).
3. Custom domains (plan below).
4. Terms of Service, Data Processing Agreement and privacy notices: a first draft was written in the chat on
   16 December 2026 and parked "for the end" (saved in docs/legal-draft.md); the open points were the agency's legal entity details, cold
   emails to businesses under Latvian law, the liability limits, and Groq (a US AI provider).

## Next: custom domains (planned, not started; wait for "start")

Goal: each client's site opens at its own address (abele.lv, www.abele.lv).

1. The client (or the Boss) buys the domain from a registrar for .lv addresses.
2. In the client workspace, a "Website address" section: they type the domain.
3. The agency shows the two DNS records to add (www → the Render service; the bare domain → Render's address),
   with copy buttons.
4. "Check now", and an automatic check every 15 minutes, with a plain message of what is right or wrong.
5. When the records are right, the agency adds the domain to the Render service through Render's API; Render
   issues the free HTTPS certificate.
6. The agency opens https://the-domain to confirm the right site loads, then marks it live.
7. The client gets an automatic email ("Your website is now at abele.lv"); the workspace notes it.

Once live: the domain shows that client's site (menu page, bookings and chatbot work there); /sites/<slug>/
redirects to the domain; QR codes, the finished email and booking emails use it; the Boss pages and client
sign-in never open on a client's domain. Arturs sets a domain up when a client asks in the chat (asks first if
they have no domain yet). The Boss sees each domain's status in the workspace and can add or check one.
Oskars's monthly check also checks live domains.

Needs from the Boss: a Render API key and the service ID (without them, step 5 is done by hand in Render).
Check Render's limit on custom domains per plan.

## After that (order agreed)

1. Arturs sets up bookings or a domain when a client asks in the chat, and asks first if anything is missing.
2. Payments (Stripe Checkout at draft approval), after the pricing decisions below.
3. Running it alone: tests before each deploy (GitHub Actions), error alerts in the daily brief, nightly
   encrypted database backups, Oskars checks domains and certificates.
4. GDPR tools: a privacy notice on each client site from their profile; "export or delete one guest's data" in
   the Boss screen.

## Plans (decided 16 December 2026)

- Starter €10.99, Pro €24.99, Business €59.99 a month; a one-time project priced by quote.
- A custom domain is in no plan: the client buys their own, or the agency buys it with the client's money.
- For now no money moves: the Boss marks a plan active once paid. Stripe or Wise are added later.

## Decisions the Boss still has to make

1. Pricing model: setup fee + monthly subscription (suggested), one-time only, or both as options.
2. Plans and prices (for example basic: site, hosting, monthly check, dashboard; fuller: plus QR menu with
   ordering, bookings, chatbot). Check what two or three Riga agencies charge first.
3. How clients pay: card through Stripe, bank-transfer invoices, or both.
4. When they pay: suggested at draft approval, before the site goes live.
5. Minimum term (for example 12 months) or a discount for a year upfront.
6. What happens when payments stop (reminder, grace period, then offline), written in the terms.
7. Who buys domains: the client (suggested) or the agency.
8. How long bookings are kept by default (now 180 days; each restaurant can change it).

## Only the Boss can do

0. For the professor: on Render add BOSS_EMAIL (your own email) and deploy; sign in with that email; in Settings
   create the guest login and send its address, username and password to the professor. Demo mode is on by
   default, so nothing is sent while he tries the agency.

1. Render: move to a paid, always-on plan; create an API key (for domains).
2. Brevo: an account at brevo.com, a verified sender address; add BREVO_API_KEY and MAIL_FROM_EMAIL on Render
   (until then booking emails go through the Gmail script, which allows only a few a day).
3. Turso: check the database region; choose an EU region.
4. Stripe account, once pricing is decided.
5. A free uptime monitor (for example UptimeRobot).
6. A lawyer who knows GDPR in Latvia checks, once: client terms, the data processing agreement, the privacy
   notice template.
7. Groq (the AI) is a US company: check its data terms, or keep guests' personal data out of the AI.
8. Laristita clean-up: "Reset test activity" in its workspace; delete the test login emails in Gmail; rebuild
   its look on the Websites page if wanted.
9. A Google Business Profile for each client once their domain is live.
10. Update the Gmail script (done): login emails go to the client even in test mode (`m.direct`).
