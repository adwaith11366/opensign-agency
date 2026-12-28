---
title: "OpenSign AI: UI/UX Design"
subtitle: "Information Security, Protection and Cryptography project"
---

# Design goals and principles

The Boss runs the agency alone, often from a phone, and clients are café and salon owners without technical knowledge. The design goals follow from that: every module one click away; the state of the agency visible at a glance (counts, statuses, colours that mean one thing each); plain words instead of technical terms; nothing irreversible without a confirmation; and security that is visible where it matters (the demo-mode bar, the two-step code step, masked contacts for the guest, "Held" labels) without getting in the way.

Principles used throughout: one layout for every Boss page (sidebar menu, page head with title and one-line purpose, actions on the right, content below); status always shown with the same coloured badge (grey Queued, blue In Progress, red Blocked, green Completed); every action answers with a short message (a toast); empty states say what to do next; errors say what happened and what to do, never a code.

# Personas

The personas are defined in the PRD: the Boss (founder, the only human in the agency, needs control and approvals), the client (café owner, mostly on a phone, wants changes without learning a tool), the lecturer (guest login, must try everything safely) and the website visitor (books a table). The Boss's pages are dense and filterable; the client's page has one column of plain sections and a chat; the guest sees the Boss's pages with a notice and masked contacts; the visitor sees only the finished website.

# Information architecture

![Role access to the dashboards](diagrams/png/19-dashboards-rbac.png)

| Area | Pages | Role |
|---|---|---|
| Sign-in | `/login` (Boss, guest), `/client` (client) | Everyone |
| Boss Command Center (`/app`) | Employees (overview), Projects, Task board, Assign a task, Reports, Chat, Leads, Workspaces, Websites, Photos, Company mail, Bookings, Orders, Approvals, Ready to launch, Ledger, Audit log, Settings | Owner, guest |
| Client page (`/client`) | Project and stages, profile and account (password, two-step login), website preview and live studio, My business tabs (Bookings, Plans and payment, Name and words, Menu, Photos, Contact details) | Client |
| Public | Demo and client websites (`/sites/...`), booking form, chatbot, booking links | Visitors |

The five required modules map to: (A) Communication channel / task assignment: Assign a task, and Chat (create a task from a message); (B) Live Task Board: Task board; (C) Reports: Reports; (D) Chat with the Project Manager and employees: Chat; (E) Employee Overview: Employees. The sales module is Leads, Projects, Approvals and Ready to launch.

# Wireframes (low fidelity)

The wireframes show only layout and content blocks, before colours and real content.

![Figure 1. Wireframe: Login](wireframes/wf-01-login.png)

![Figure 2. Wireframe: Employee Overview](wireframes/wf-02-employee-overview.png)

![Figure 3. Wireframe: Task assignment](wireframes/wf-03-assign-task.png)

![Figure 4. Wireframe: Live Task Board](wireframes/wf-04-task-board.png)

![Figure 5. Wireframe: Task details](wireframes/wf-05-task-details.png)

![Figure 6. Wireframe: Reports](wireframes/wf-06-reports.png)

![Figure 7. Wireframe: Chat](wireframes/wf-07-chat.png)

![Figure 8. Wireframe: Sales: leads](wireframes/wf-08-leads.png)

![Figure 9. Wireframe: Approvals](wireframes/wf-09-approvals.png)

![Figure 10. Wireframe: Ready to launch](wireframes/wf-10-ready-to-launch.png)

![Figure 11. Wireframe: Client dashboard](wireframes/wf-11-client-dashboard.png)

![Figure 12. Wireframe: Phone layouts](wireframes/wf-12-mobile.png)


# High-fidelity mockups

The high-fidelity designs were built directly in HTML and CSS and iterated in the browser, so the mockups below are screenshots of the finished pages. They were taken from a local copy of the agency filled with sample data (made-up businesses with reserved `.example` email addresses); photos from the image CDN were not reachable from that machine, so some photo areas are blank. No Figma file was made; the HTML/CSS source in the repository is the design file.

![Figure 13. Sign-in page of the Boss Command Center](screens/01-login.png)

![Figure 14. Two-step login: the code from the authenticator app after the password](screens/02-login-two-step.png)

![Figure 15. Employee Overview: a card for each of the 8 employees (module E)](screens/03-employee-overview.png)

![Figure 16. Communication channel: assign a task to Mara or any employee (module A)](screens/04-assign-task.png)

![Figure 17. Live Task Board in columns with filters (module B)](screens/05-live-task-board.png)

![Figure 18. Task details with output and timeline](screens/06-task-details.png)

![Figure 19. Reports with KPIs, charts and CSV export (module C)](screens/07-reports.png)

![Figure 20. Chat with the Project Manager and each employee (module D)](screens/08-chat-page.png)

![Figure 21. Projects: a search and the businesses it found](screens/09-projects.png)

![Figure 22. Sales module: lead list with search, filters and the Find more bar](screens/10-leads.png)

![Figure 23. Client workspaces](screens/11-workspaces.png)

![Figure 24. Demo and client websites](screens/12-websites.png)

![Figure 25. Approvals: the Boss reviews, approves, sends back or sends](screens/13-approvals.png)

![Figure 26. Ready to launch: what is prepared for each business](screens/14-ready-to-launch.png)

![Figure 27. Bookings across all client websites](screens/15-bookings.png)

![Figure 28. Audit log of sign-ins, failures and changes](screens/16-audit-log.png)

![Figure 29. Settings: demo mode, guest login, two-step login, demo client](screens/17-settings.png)

![Figure 30. A client workspace as the Boss sees it](screens/18-client-workspace-boss-view.png)

![Figure 31. The guest login sees email addresses and phone numbers masked](screens/19-guest-leads-masked.png)

![Figure 32. Client sign-in](screens/20-client-login.png)

![Figure 33. Client dashboard: project stage, profile, website preview and live studio](screens/21-client-dashboard.png)

![Figure 34. Client: plans and payment](screens/23-client-plans.png)

![Figure 35. Client: bookings and booking settings](screens/24-client-bookings.png)

![Figure 36. A demo website as a visitor sees it](screens/25-demo-website.png)

![Figure 37. Phone: sign-in](screens/26-mobile-login.png)

![Figure 38. Phone: the task board (menu scrolls sideways)](screens/27-mobile-task-board.png)

![Figure 39. Phone: the client page](screens/28-mobile-client.png)


# Colour palette, typography and design system

| Token | Colour | Use |
|---|---|---|
| `--ink` | #1d2433 | Text |
| `--quiet` | #5d6778 | Secondary text |
| `--bg` | #f6f7f9 | Page background |
| `--panel` | #ffffff | Panels and cards |
| `--line` | #e2e6ec | Borders |
| `--accent` | #0b6e99 | Primary buttons, links, In Progress |
| `--good` | #1a7f4b | Completed, approved, ready |
| `--warn` | #9a6a00 | Demo mode, waiting |
| `--bad` | #c4302b | Blocked, failed, danger buttons |
| `--queued` | #6b7280 | Queued |
| Sidebar | #04120f with #34f0a0 highlight | Brand (OpenSign AI logo colours) |

Typography: the system UI font stack (Segoe UI, system-ui, -apple-system, Helvetica, Arial) at 14 to 15 px for text, bold page titles, a monospace stack for task ids. Components: panels, stat tiles, badges, buttons (primary, good, danger, small), toolbars of filters, tables, cards on the board, toasts, a modal for task details, tabs on the client page. The demo websites use their own design system (`templates/cinematic`), with a motion style chosen per site.

# Responsive layouts

Desktop (over 1100 px): sidebar and content side by side, grids of 4. Tablet (800 to 1100 px): grids drop to 2 columns. Phone (under 800 px): the sidebar becomes a header with one row of menu items that scrolls sideways and keeps the current page in view; notices and filters wrap; the task board's four columns scroll sideways inside the board, one column per screen; tables scroll horizontally; the client page stacks the preview and the chat and offers a Phone/Computer switch for the preview. Figures 37 to 39 show the phone layouts.

# Accessibility

Form fields have labels (`<label for>`), buttons are real `<button>` elements reachable with the keyboard, tabs on the client page use `role="tab"` and `aria-selected`, images have `alt` text, status is never shown by colour alone (each badge also has a word), text contrast follows the dark-on-light palette above, and inputs use the right mobile keyboard (`inputmode="email"`, `inputmode="numeric"`) and autocomplete hints (`current-password`, `new-password`, `one-time-code`). Improvements planned: a full WCAG 2.1 AA audit with a screen reader.

# Security in the UI

| Where | What the user sees |
|---|---|
| Sign-in | A plain error that does not say whether the username or the password was wrong; after 5 failures, "This account is locked for N more minutes" |
| Two-step step | A second field "Code from your authenticator app" appears after a correct password; an expired step returns to the password |
| Two-step setup | A QR code and a key shown once; turning it off asks for the password and a code |
| Session timeout | After 12 hours (owner, guest) or 3 days (client) any action returns to the sign-in page |
| Demo mode | A yellow bar on every page: nothing is sent to businesses or guests |
| Sending | Approvals shows "Hold (demo mode)" while in demo mode; live, a send asks twice, the second time by typing SEND |
| Going live | A yes, then the password; if the Gmail script is in test mode, a warning and two more checks |
| Guest login | A notice on every page and masked emails and phones |
| Errors | Messages that say what to do; no codes or stack traces |
