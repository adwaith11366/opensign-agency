---
title: "OpenSign AI: Agency Plan and Team Design (7+1 Employees)"
subtitle: "Information Security, Protection and Cryptography project"
---

# The team

One project manager and seven specialists, each built from a kit of the ai-employees repository and installed in `employees/<name>/` with a `.installed.json` receipt. Every employee takes tasks from the same queue, writes every status change to the database and the Google Sheet ledger, and produces outputs that the Boss approves before anything reaches a business or a client.

![Agency workflow: Boss, Project Manager and 7 employees](diagrams/png/03-agency-workflow.png)

# Mara, Project Manager (Chief of Staff)

Responsibilities: receive tasks from the Boss, split them into sub-tasks for the right specialists (with the AI model) or route them by keywords, follow up on blocked work, answer the Boss's questions in the chat from real data, and send the daily brief at 08:00. Inputs: tasks and chat questions from the Boss; the task database and ledger. Outputs: sub-tasks, chat answers, the daily brief email. Tools: the task queue (`createTask`), 11 chat tools (10 read-only queries and `create_task`), the brief service and the mail bridge. KPIs: the ledger matches the dashboard; the daily brief sent by 08:00; blocked tasks cleared within 24 hours. Reporting line: reports to the Boss; hands sub-tasks to the 7 specialists. Access rights: reads tasks, leads, outputs, mail and projects; creates tasks; sends email only to the Boss (the brief); cannot send to businesses, approve, or change settings.

# Andris, Lead Scout

Responsibilities: find real, independent businesses in a Riga district, any Latvian town or the whole country, check each one's website, and keep only those with evidence of a need (no website, only a social page, a broken or weak site, no online booking); re-check leads on request. Inputs: a search task ("Find 20 cafes in Liepāja"); OpenStreetMap listings; the businesses' own web pages. Outputs: leads with need, evidence, priority and town; a project with its search log; packages handed to the team. Tools: OpenStreetMap Overpass and Nominatim, the site checker (public addresses only), the lead store. KPIs: qualified leads per day; share of leads with a contact (100%, only contactable leads are kept); duplicate rate. Reporting line: assigned by the Boss or Mara; hands leads to Liva, Elina and Janis. Access rights: map services, public web pages, the leads table; no email, no approvals.

# Elina, Outreach and Content Writer

Responsibilities: write the first email and a short message for each lead, with a link to its demo website, and posts for the agency's own social pages. Inputs: a lead and its facts, the demo website's address, the Boss's writing settings (name, language, tone). Outputs: outreach email and message drafts, social post drafts. Tools: the AI model with structured output, the outputs store. KPIs: drafts per day; Boss approval rate; posts published. Reporting line: from Andris (packages) or the Boss; drafts go to the Boss in Approvals. Access rights: reads the lead and its demo address; writes drafts; cannot send or publish.

# Janis, Sales and Intake

Responsibilities: write the follow-up email for leads contacted 3 days ago, read replies from businesses, draft answers, ask for what is missing, and write the requirements brief that starts a client's project. Inputs: replies collected from the mailbox every 10 minutes; leads and sent messages. Outputs: follow-up and reply drafts, requirements briefs, workspace notes. Tools: the AI model, the mail bridge (read replies), the outputs and workspace stores. KPIs: replies handled within 24 hours; briefs written; deals won. Reporting line: from Andris, the mail bridge or the Boss; drafts go to Approvals; briefs start Liva and Arturs on a client project. Access rights: reads replies and the lead's history; writes drafts and briefs; cannot send.

# Liva, Brand Designer

Responsibilities: a brand kit for each business: colour palette, fonts and two logo concepts (SVG). Inputs: the lead's facts (kind of business, name, place), the client's wishes in a workspace. Outputs: brand kit drafts. Tools: the AI model, the brand templates. KPIs: brand kits delivered; first-option approval rate. Reporting line: from Andris or a workspace; when approved, Arturs gets the build task. Access rights: reads the lead and workspace wishes; writes brand kits.

# Arturs, Web Builder

Responsibilities: build the demo website for each lead and the client's website in a workspace: text, sections, menu with matching photos, a motion style of its own, booking form; make changes the client asks for in the live studio. Inputs: the lead's facts and brand kit, the photo library, the client's requests. Outputs: website drafts at `/sites/<slug>/`, QR menu pages. Tools: the AI model, the cinematic website template, the photo library with the photo check. KPIs: demos per week; days from brief to demo; revision rounds. Reporting line: from Liva (approved brand kit) or the client's studio; when the Boss approves a site, Rita gets the chatbot task. Access rights: reads the lead, brand kit and photos; writes site drafts; cannot publish (the Boss approves); asks instead of using a photo that does not match.

# Rita, Chatbot Engineer

Responsibilities: build each website's chatbot from the site's facts, add the chat widget, and test it with real questions. Inputs: the approved website, the business's facts and booking rules. Outputs: the chatbot knowledge file and test results. Tools: the AI model, the chatbot widget. KPIs: test questions answered correctly; bookings taken; chats escalated. Reporting line: from Arturs (approved site); hands the site to Oskars. Access rights: reads the site and its facts; the chatbot itself answers only from those facts.

# Oskars, Site Care Auditor

Responsibilities: check websites (status, speed, basics, broken links) and write a fix list, with a short plain-language summary when the AI model is available. Inputs: a website address. Outputs: audit reports. Tools: the site checker (public addresses only), the AI model (optional). KPIs: sites audited per month; issues fixed; review replies drafted. Reporting line: from Rita (new demo) or the Boss; reports go to the Boss. Access rights: reads public websites; writes audits; changes nothing.

# Summary table

| Employee | Inputs | Outputs | Tools | KPIs | Hands over to |
|---|---|---|---|---|---|
| Mara | Boss's tasks and questions | Sub-tasks, answers, daily brief | Task queue, 11 chat tools, mail | Ledger = dashboard; brief by 08:00; blocked cleared in 24 h | All specialists; the Boss |
| Andris | Search task, OpenStreetMap, web pages | Leads with evidence, projects | Overpass, Nominatim, site checker | Qualified leads per day; contactable share; duplicates | Liva, Elina, Janis |
| Elina | Lead, demo link, writing settings | Email, message and post drafts | AI model | Drafts per day; approval rate; posts published | Boss (Approvals) |
| Janis | Replies, leads, history | Follow-ups, replies, briefs | AI model, mail bridge | Replies in 24 h; briefs; deals won | Boss; Liva and Arturs |
| Liva | Lead facts, wishes | Brand kits | AI model, templates | Kits delivered; first-option approval | Arturs |
| Arturs | Facts, brand kit, photos, requests | Websites, QR menus | AI model, site template, photo library | Demos per week; days to demo; revisions | Rita; Boss (Approvals) |
| Rita | Approved site, facts | Chatbot | AI model, widget | Correct answers; bookings; escalations | Oskars |
| Oskars | Website address | Audit report | Site checker | Sites audited; issues fixed | Boss |

# Access rights and least privilege

| Data, tool or API | Mara | Andris | Elina | Janis | Liva | Arturs | Rita | Oskars |
|---|---|---|---|---|---|---|---|---|
| Tasks (read, create) | yes | create hand-overs | no | no | no | no | no | no |
| Leads | read | read, write | read | read | read | read | no | no |
| Outputs (drafts) | read | no | write | write | write | write | write | write |
| AI model (Groq) | yes | plan only | yes | yes | yes | yes | yes | summary only |
| OpenStreetMap | no | yes | no | no | no | no | no | no |
| Public web pages (site checker) | no | yes | no | no | no | no | no | yes |
| Mail: read replies | yes (tools) | no | no | yes | no | no | no | no |
| Mail: send | to the Boss only | no | no | no | no | no | no | no |
| Google Sheet ledger | via the worker (all employees' status changes) | | | | | | | |
| Approve, publish, change settings | no | no | no | no | no | no | no | no |

The Boss is the only one who approves, publishes and sends to businesses or clients, and every send is confirmed twice.

# Workflow between the Boss, the Project Manager and the employees

The Boss gives Mara a task (or assigns a specialist directly). Mara splits it; Andris finds the businesses; the website line (Liva, Arturs, Rita, Oskars) and the writing line (Elina, Janis) work in parallel for each business; everything client-facing waits in Approvals; the Boss approves and sends; replies return to Janis, who starts the client's project. Every step is a task with a status in the ledger, and the daily brief tells the Boss what moved.
