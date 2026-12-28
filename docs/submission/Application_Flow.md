---
title: "OpenSign AI: Application Flow"
subtitle: "Information Security, Protection and Cryptography project"
---

# User journey of the Boss, from sign-in to a completed task

1. The Boss opens the public HTTPS address, enters email and password, then the 6-digit code from the authenticator app, and lands on the Employee Overview.
2. In Assign a task (or by asking Mara in Chat) the Boss writes "Find 20 cafes in Liepāja without a website", chooses Andris or Mara, a priority and a deadline.
3. The task appears on the Live Task Board as Queued and as a new row in the Google Sheet ledger.
4. Within seconds the worker gives it to Andris: In Progress on the board and in the sheet.
5. Andris searches the map, checks each business's website and saves the ones with a need; he hands them to Liva, Elina and Janis, whose tasks appear on the board.
6. Liva makes brand kits, Arturs builds demo websites, Rita adds chatbots, Oskars checks the sites; Elina writes the emails. Each task moves to Completed with a summary and a link.
7. The Boss opens Approvals, reads each email and website, edits or sends back what is wrong, approves the rest.
8. In demo mode the approved emails are held ("Ready to launch" shows them as ready). Live, the Boss sends each one, or all at once, confirming twice.
9. A reply arrives; it becomes a task for Janis; the Boss opens a workspace, makes a client login, and the client continues in their own page.
10. At 08:00 the next day the daily brief arrives by email with what was completed, what is in progress and what is blocked.

# Login and authentication flow (with MFA and a failed login)

![Login sequence](diagrams/png/09-seq-login.png)

The password step checks the lockout and the per-address limit first, then the password in constant time. A wrong password counts one failure for the account and one for the address, is written to the audit log, and shows "Wrong username or password". After 5 failures on an account it is locked for 15 minutes ("This account is locked for N more minutes"), and after 8 from one address that address waits 10 minutes. A right password with two-step login on returns a ticket (valid 5 minutes) and the page shows the code field; a wrong code counts as a failure; the right code, used for the first time, sets the session cookie and records "signed in". The guest login always has the code step; clients have it when they turn it on.

# Task assignment flow: Boss to Project Manager or employee to status updates to the Google Sheet ledger

![Task assignment sequence](diagrams/png/10-seq-task-assignment.png)

A task is created through Assign a task, the chat (`create_task`), Mara (sub-tasks) or another employee (hand-over). It gets the next id, status Queued and a `task_events` row, and is appended to the ledger. The worker gives each idle employee its oldest Queued task; status changes are written to the database, the task's timeline and the same ledger row. The board refreshes every 5 seconds.

# Task status flow

![Task statuses](diagrams/png/18-task-status.png)

Queued, In Progress, then Completed (with an output summary and link) or Blocked (with the reason: a missing resource, a service that is down, something only the Boss can decide). A blocked task shows its reason on the board, in the ledger and in the daily brief; Retry puts it back to Queued.

# Chat flow: Boss question to Project Manager to ledger and database to answer

![Chat with the Project Manager](diagrams/png/11-seq-chat-pm.png)

The question is saved (encrypted). The model receives the conversation and the list of tools, never the data itself; it calls tools such as `list_tasks {status: Blocked}`, which run database queries; it answers only from those results. Example questions that the chat answers from real data: how many projects and tasks are running; the status of the sales team and how many leads were found today; how many posts were published today and where; which tasks are blocked and why; which employee completed the most tasks this week.

# Chat task creation flow

When the Boss writes "Assign a new task to Elina, the content writer: write 3 LinkedIn posts about our new service, due tomorrow", the model calls `create_task` with the employee, title and deadline; the server creates the task exactly as the Assign page does (Queued, ledger row, timeline) and the chat confirms the new task id. The task then follows the normal flow.

# Lead flow: lead generator to lead list to closer to proposal draft to Boss review and approval to proposal sent to accepted or rejected

![From a lead to a client](diagrams/png/14-activity-lead-to-client.png)

In this agency the lead generator is Andris and the closers are Elina (first email and message) and Janis (follow-up, replies, intake); the "proposal" is the personalised email with a link to the business's own demo website. Lead statuses: New, Preparing, Draft ready, Approved to send, Contacted, Replied, Interested, Follow up later, Won, or Not interested, No need found, Do not contact, Dismissed.

![Proposal approval and sending](diagrams/png/12-seq-proposal-send.png)

# Client flow: client login to services, tasks, deliverables and proposals, accept or reject

The client signs in at `/client` (and enters a code if two-step login is on). The first time, they set up a profile. Their page shows the project's six stages (Collecting, Plan ready, Building, Review, Final touch, Published), the website preview on computer and phone views, and the live studio, where they ask Arturs for changes and see them applied. In My business they confirm or decline bookings, edit the name, texts, menu, photos and contact details, choose a plan or request a quote, and accept or decline a quote the agency writes. When the client approves the draft, the team does the final touch and the Boss publishes; the "your website is finished" email then waits in Approvals.

# Daily email report flow

![Daily email](diagrams/png/13-seq-daily-email.png)

Every minute the server checks whether it is past 08:00 in Riga and the brief has not been attempted today. It builds the brief from the database (completed, in progress and blocked tasks, KPIs per employee) and sends it to the Boss. The brief can also be previewed and sent from Settings.

# Report generation and export flow

The Reports page asks `/api/reports?period=day|week`, which computes the agency's and each employee's KPIs from the tasks, outputs and leads; Chart.js draws the charts; Export CSV downloads `/api/reports/export.csv` with the same numbers (UTF-8 with BOM, opens in Excel). Leads and the audit log have their own CSV export; the browser's Print to PDF saves any report page as PDF.

# Error, exception and security flows

| Situation | What happens |
|---|---|
| Wrong password | 401 "Wrong username or password"; failure counted; audit log |
| Too many failures | 429 "This account is locked for N more minutes" or "Too many attempts. Wait 10 minutes."; audit log |
| Wrong or reused two-step code | 401 "That code is not right..."; failure counted |
| Expired sign-in step | 401 "The sign-in expired. Enter your password again." |
| Expired session | The next API call returns 401 and the page goes to the sign-in page |
| Guest tries a switch or a delete | 403 "The guest login cannot do this. Only the owner of the agency can."; audit log |
| Client asks for another client's data | Impossible by design: the workspace comes from the client's own cookie |
| AI API unavailable | The task becomes Blocked: "... needs the AI model for this task ... Then press Retry." |
| Map services down | Andris tries Overpass servers in turn, then Nominatim; if all fail, Blocked: "Press Retry later." |
| Google Sheet unavailable | The task continues; the row is marked unsynced and retried every minute |
| Email not set up or daily limit reached | The send is refused with the reason and the email stays approved; Send all approved waits until the next day |
| Send without the second confirmation | 400 "Confirm twice before sending: type SEND the second time." |
| Unexpected server error | 500 with a short message; details only in the server log |
