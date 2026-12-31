# Builds the 25-slide presentation (Part J) as PPTX, with speaker notes. The title slide reads report/cover.json.
# Usage: python3 build_slides.py OUT.pptx
import json, os, sys
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); SUB = os.path.dirname(HERE)
DARK, MINT, INK, QUIET, LINE = RGBColor(0x04, 0x12, 0x0F), RGBColor(0x34, 0xF0, 0xA0), RGBColor(0x1D, 0x24, 0x33), RGBColor(0x5D, 0x67, 0x78), RGBColor(0xE2, 0xE6, 0xEC)
prs = Presentation(); prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
W, H = prs.slide_width, prs.slide_height
blank = prs.slide_layouts[6]
n = 0

def text(slide, x, y, w, h, lines, size=18, color=INK, bold=False, bullet=False, align=None):
    tb = slide.shapes.add_textbox(x, y, w, h); tf = tb.text_frame; tf.word_wrap = True
    for i, line in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        r = p.add_run(); r.text = (u'\u2022  ' if bullet else '') + line
        r.font.size = Pt(size); r.font.color.rgb = color; r.font.bold = bold; r.font.name = 'Calibri'
        p.space_after = Pt(8 if bullet else 2)
        if align: p.alignment = align
    return tb

def slide(title, notes=''):
    global n
    n += 1
    s = prs.slides.add_slide(blank)
    bar = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, W, Inches(1.05)); bar.fill.solid(); bar.fill.fore_color.rgb = DARK; bar.line.fill.background()
    acc = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, Inches(1.05), W, Inches(0.06)); acc.fill.solid(); acc.fill.fore_color.rgb = MINT; acc.line.fill.background()
    text(s, Inches(0.5), Inches(0.2), Inches(11.5), Inches(0.8), [title], 28, RGBColor(0xFF, 0xFF, 0xFF), True)
    text(s, Inches(12.1), Inches(0.32), Inches(1), Inches(0.5), [str(n)], 14, MINT, True, align=PP_ALIGN.RIGHT)
    text(s, Inches(0.5), Inches(7.05), Inches(10), Inches(0.35), ['OpenSign AI · Information Security, Protection and Cryptography · Riga Nordic University'], 10, QUIET)
    if notes: s.notes_slide.notes_text_frame.text = notes
    return s

def picture(s, path, x, y, maxw, maxh):
    path = os.path.join(SUB, path)
    # A smaller copy for the slide (the originals are full size).
    small = os.path.join('/tmp', 'opensign-slide-' + os.path.basename(path).replace('.png', '.jpg' if '/screens/' in path else '.png'))
    with Image.open(path) as im:
        im.thumbnail((1800, 1800))
        (im.convert('RGB').save(small, quality=82) if small.endswith('.jpg') else im.save(small, optimize=True))
    path = small
    with Image.open(path) as im: iw, ih = im.size
    r = min(maxw / iw, maxh / ih)
    w, h = int(iw * r), int(ih * r)
    s.shapes.add_picture(path, x + (maxw - w) // 2, y + (maxh - h) // 2, w, h)

def table(s, x, y, w, rows, colw=None, size=12, heads=(0,)):
    t = s.shapes.add_table(len(rows), len(rows[0]), x, y, w, Inches(0.4) * len(rows)).table
    for i, row in enumerate(rows):
        for j, v in enumerate(row):
            c = t.cell(i, j); c.text = v
            for p in c.text_frame.paragraphs:
                for r in p.runs: r.font.size = Pt(size); r.font.bold = i in heads; r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF) if i in heads else INK
            c.fill.solid(); c.fill.fore_color.rgb = DARK if i in heads else (RGBColor(0xF6, 0xF7, 0xF9) if i % 2 else RGBColor(0xFF, 0xFF, 0xFF))
    if colw:
        for j, cw in enumerate(colw): t.columns[j].width = Emu(int(w * cw))
    return t

L, T, CW, CH = Inches(0.6), Inches(1.4), Inches(12.1), Inches(5.5)
half = Inches(5.9)

# 1 Title
cover = json.load(open(os.path.join(SUB, 'report', 'cover.json'), encoding='utf8')) if os.path.exists(os.path.join(SUB, 'report', 'cover.json')) else None
n += 1
s = prs.slides.add_slide(blank)
bg = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, W, H); bg.fill.solid(); bg.fill.fore_color.rgb = DARK; bg.line.fill.background()
logo = os.path.join(SUB, '..', '..', 'public', 'logo.webp')
try:
    Image.open(logo).convert('RGBA').save('/tmp/opensign-logo.png'); s.shapes.add_picture('/tmp/opensign-logo.png', Inches(0.7), Inches(0.7), height=Inches(1.6))
except Exception: pass
text(s, Inches(0.7), Inches(2.6), Inches(12), Inches(1), ['OpenSign AI'], 54, MINT, True)
text(s, Inches(0.7), Inches(3.55), Inches(12), Inches(0.8), ['A secure autonomous AI agency for small businesses'], 26, RGBColor(0xFF, 0xFF, 0xFF))
lines = ['Information Security, Protection and Cryptography', 'Riga Nordic University']
if cover: lines = [f"{cover['name']} · Student ID {cover['id']}", cover['programme'], f"Supervisor: {cover['supervisor']}"] + lines + [cover['date']]
text(s, Inches(0.7), Inches(4.6), Inches(12), Inches(2.5), lines, 18, RGBColor(0xD3, 0xE6, 0xE1))
s.notes_slide.notes_text_frame.text = 'Introduce yourself, the subject and the project: OpenSign AI, an agency of eight AI employees that finds small businesses without a website and prepares one for them, built and secured for this course.'

s = slide('Problem statement', 'Two problems: small businesses that cannot be found or booked online, and the security risks of letting AI agents act for a business.')
text(s, L, T, half, CH, ['Many small Latvian businesses have no website, only a social page, or a broken site without booking', 'Customers cannot find hours or a menu, or book, so they go elsewhere', 'Agencies start with meetings and quotes before the owner sees anything', 'Autonomous AI agents bring new risks: leaked personal data, prompt injection, emails sent without control, stolen credentials'], 20, bullet=True)
picture(s, 'screens/25-demo-website.png', Inches(6.9), T, Inches(5.8), CH)

s = slide('Objective', 'The purpose of the project in one sentence, then the security objectives, framed as confidentiality, integrity and availability.')
text(s, L, T, CW, Inches(1.2), ['Design, build, host and secure an autonomous AI agency of 7+1 AI employees, directed from a Boss Command Center, that prepares websites, chatbots and outreach for small businesses under the owner\'s control.'], 22)
table(s, L, Inches(3.0), CW, [['Confidentiality', 'Integrity', 'Availability'], ['Each role sees only its data; AES-256-GCM at rest; HTTPS; contacts masked for the guest', 'Signed sessions; only the owner approves and sends; audit log; CI on every commit', 'Rate limits and lockout; fallbacks for AI, maps, sheet and mail; database outside the container']], size=15)

s = slide('Goal', 'The end goals and the measurable targets used to judge the project.')
text(s, L, T, CW, CH, ['Five Boss modules working with live data: task assignment, Live Task Board, reports, chat, employee overview', 'Every task in a Google Sheet ledger; a daily email report at 08:00', 'Separate dashboards for the Boss, clients and the sales work', 'Hosted on a public HTTPS address', 'Targets: 20 qualified leads with a demo site a day; ledger = dashboard; 0 high vulnerabilities; 0 secrets in git; 0 emails without two confirmations'], 21, bullet=True)

s = slide('Agency proposal and agency type', 'What the agency is, who its client is, and the five services. Then why it suits a team of AI employees.')
text(s, L, T, half, CH, ['Type: web design and online presence agency for small local businesses, run by AI employees and one human owner', 'Client: owners of cafés, bakeries, salons, barbers, shops in Latvia', 'Services: websites; online booking; website chatbot; brand kits; website care with a live studio', 'Plans: EUR 10.99, 24.99, 59.99 a month, or a one-time quote'], 19, bullet=True)
text(s, Inches(6.9), T, Inches(5.8), CH, ['Why 7+1 AI employees', 'Clear, repeatable steps with a document between each', 'Many businesses in parallel', 'The risky steps (contacting, publishing) are exactly where the owner approves'], 19, bullet=True)

s = slide('Agency and team design (7+1) and workflow', 'Mara coordinates; Andris finds leads; the website line and the writing line work in parallel; everything client-facing stops at Approvals.')
table(s, L, T, Inches(5.4), [['Employee', 'Role'], ['Mara', 'Project Manager'], ['Andris', 'Lead Scout'], ['Elina', 'Outreach and Content'], ['Janis', 'Sales and Intake'], ['Liva', 'Brand Designer'], ['Arturs', 'Web Builder'], ['Rita', 'Chatbot Engineer'], ['Oskars', 'Site Care Auditor']], [0.35, 0.65], 14)
picture(s, 'diagrams/png/03-agency-workflow.png', Inches(6.2), T, Inches(6.6), CH)

s = slide('PRD summary', 'Personas, requirements and success metrics from the PRD.')
text(s, L, T, half, CH, ['Personas: the Boss, the client (café owner), the lecturer (guest), the website visitor', '19 user stories; 29 functional requirements (FR-01 to FR-29) across the five modules, sales, client and public features', '17 security requirements (SR-01 to SR-17)', 'MoSCoW: payments, custom domains, other countries are Won\'t-have for this release'], 18, bullet=True)
table(s, Inches(6.9), T, Inches(5.8), [['Success metric', 'Target'], ['Qualified leads per day', '20'], ['Ledger matches dashboard', '100%'], ['Daily brief by 08:00', 'every day'], ['High vulnerabilities', '0'], ['Secrets in the repository', '0'], ['Emails without two confirmations', '0']], [0.65, 0.35], 14)

s = slide('TRD summary', 'The technical layers in one view; the full API list and tables are in the TRD.')
table(s, L, T, CW, [['Layer', 'Implementation'], ['Web', 'Plain HTML/CSS/JS, hash routes, Chart.js, strict CSP, 5 s live refresh'], ['Mobile', 'Responsive: 1100 px and 800 px breakpoints, sideways menu, Phone/Computer preview'], ['Backend', 'Node.js 22, Express 5, REST with 130 routes, JSON errors, server-side validation'], ['AI agents', '8 employees from ai-employees kits (.installed.json), worker every 4 s, Groq model, tool-calling chat'], ['Database', 'SQLite via libSQL on Turso: 23 tables; Google Sheet ledger with 12 columns'], ['Cloud', 'Render web service over HTTPS, secrets in the environment, manual deploys, GitHub Actions CI']], [0.18, 0.82], 15)

s = slide('Technology used', 'Tools, languages, frameworks, AI models and platforms.')
table(s, L, T, CW, [['Area', 'Technology'], ['Languages', 'JavaScript (Node.js 22, browser ES2020), HTML, CSS, SQL'], ['Frameworks and libraries', 'Express 5.3, libsql 0.5, @googleapis/sheets 18.3, nodemailer 11.4, qrcode 1.5, Chart.js 4.6'], ['AI models', 'Groq openai/gpt-oss-120b; Ollama qwen3.5:4b (local); Anthropic Claude (optional)'], ['Platforms and APIs', 'Render, Turso, Google Sheets API, Gmail Apps Script, Brevo, OpenStreetMap, GitHub Actions'], ['Cryptography', 'node:crypto: scrypt, HMAC-SHA256, TOTP, AES-256-GCM, HKDF'], ['Development tools', 'VS Code, git, node --test, Playwright, gitleaks, npm audit, Mermaid, Claude Code']], [0.25, 0.75], 15)

s = slide('System architecture and security architecture', 'Left: the components. Right: the four trust boundaries and the controls at each.')
picture(s, 'diagrams/png/01-system-architecture.png', L, T, Inches(6.4), CH)
picture(s, 'diagrams/png/02-security-architecture.png', Inches(7.2), T, Inches(5.5), CH)

s = slide('Threat model and risk assessment', 'STRIDE over every element of the data flow diagram; risk scored as likelihood times impact before and after controls.')
table(s, L, T, CW, [['Threat (STRIDE)', 'Inherent', 'Controls', 'Residual'], ['Owner password guessed (S)', '20 High', 'Lockout, IP limit, TOTP', '5 Low'], ['Secret leaked in git (I)', '15 High', 'Env only, gitleaks in CI', '5 Low'], ['Prompt injection to harmful action (E/T)', '16 High', 'Data-not-instructions rule, no send tools, approval', '4 Low'], ['Session stolen or forged (S)', '15 High', 'HMAC, HttpOnly, Secure, HSTS', '5 Low'], ['Cross-client access (E)', '12 Medium', 'Workspace from signed cookie', '4 Low'], ['Personal data leak from DB (I)', '10 Medium', 'AES-256-GCM, retention', '6 Low']], [0.33, 0.12, 0.43, 0.12], 14)
text(s, L, Inches(5.9), CW, Inches(0.8), ['24 STRIDE threats, 8 threat actors, 6 attack scenarios: see the Threat Model.'], 15, QUIET)

s = slide('Cryptography and security controls implemented', 'Every control is in the code and tested.')
table(s, L, T, CW, [['Control', 'How'], ['Passwords', 'scrypt (N=16384, r=8, p=1), 16-byte salt, constant-time compare'], ['Two-step login', 'TOTP RFC 6238, codes used once, secret stored encrypted'], ['Sessions', 'HMAC-SHA256 signed cookies, HttpOnly, Secure, SameSite=Lax, 12 h'], ['Data at rest', 'AES-256-GCM per field, random IV, context-bound AAD, key rotation'], ['In transit', 'HTTPS (TLS at Render) + HSTS 1 year'], ['Access', 'RBAC on the server, lockout, rate limits, guest masking, audit log'], ['Headers', "CSP script-src 'self', X-Frame-Options DENY, nosniff, Permissions-Policy"], ['AI agents', 'No send/publish tools, Boss approval, two confirmations, demo mode']], [0.2, 0.8], 14)

s = slide('Backend schema, ER diagram and ledger structure', '23 tables; the encrypted fields are marked in the ER diagram. The ledger has the 9 required columns first.')
picture(s, 'diagrams/png/06-er-diagram.png', L, T, Inches(7.2), CH)
table(s, Inches(8.0), T, Inches(4.7), [['Ledger column', ''], ['A Task ID', 'F Priority'], ['B Timestamp', 'G Status'], ['C Assigned By', 'H Output / Result Link'], ['D Agent Name', 'I Completion Time'], ['E Task Description', 'J-L Deadline, Blocked Reason, Updated At']], [0.45, 0.55], 12)

s = slide('UI/UX design and dashboard screenshots', 'Boss Command Center, the client dashboard and the sales module.')
picture(s, 'screens/05-live-task-board.png', L, T, Inches(6), Inches(2.7))
picture(s, 'screens/21-client-dashboard.png', Inches(6.8), T, Inches(6), Inches(2.7))
picture(s, 'screens/10-leads.png', L, Inches(4.25), Inches(6), Inches(2.7))
picture(s, 'screens/13-approvals.png', Inches(6.8), Inches(4.25), Inches(6), Inches(2.7))

s = slide('Application flow', 'From the Boss\'s task to a published client website.')
picture(s, 'diagrams/png/14-activity-lead-to-client.png', L, T, Inches(6.2), CH)
text(s, Inches(7.0), T, Inches(5.8), CH, ['Sign in: password, then the authenticator code', 'Assign: Queued, In Progress, Completed or Blocked, all in the ledger', 'Chat: questions answered only from database tools; tasks created from chat', 'Sales: lead, demo website, email, Boss approval, send confirmed twice', 'Client: login, project stages, live studio, bookings, plans', 'Daily brief at 08:00'], 17, bullet=True)

s = slide('Hosting setup: step by step', 'How the agency is deployed; secrets are typed into Render, never committed.')
text(s, L, T, half, CH, ['1. Create a Turso database (EU region)', '2. Create a Render web service from the GitHub repository (render.yaml: Node 22, npm start)', '3. Set secrets in Render: owner login, keys, Sheet, mail webhook', '4. Manual Deploy, open /health, sign in', '5. Settings: two-step login, guest login, demo client', '6. Run the security check and the ZAP scan against the public URL'], 17, bullet=False)
picture(s, 'diagrams/png/16-deployment.png', Inches(6.7), T, Inches(6), CH)

s = slide('Security testing results', 'Real results; the live TLS and chatbot checks are run on the hosted URL.')
table(s, L, T, CW, [['Test', 'Result'], ['Automated tests (node --test)', '138 of 138 pass'], ['Black-box security checks (scripts/security-check.mjs)', '23 of 23 pass (headers, access, sessions, files, SQLi, XSS, CORS, brute force)'], ['npm audit (production dependencies)', '5 found (1 high) -> upgraded -> 0'], ['gitleaks over 76 commits', 'No leaks'], ['Lighthouse sign-in page', 'Performance 100, accessibility 100, best practices 100'], ['Findings fixed and retested', '14 (MFA, lockout, encryption, CSP, masking, prompt-injection rule...)']], [0.45, 0.55], 15)

s = slide('SWOT analysis', 'Strengths and weaknesses are internal; opportunities and threats are external.')
table(s, L, T, CW, [['Strengths', 'Weaknesses'], ['Demo before contact; 8 agents in parallel; human approval; security by design; low cost; 138 tests and CI', 'One human owner; free third-party services; incomplete map data; AI drafts need review; no payments yet'], ['Opportunities', 'Threats'], ['Many businesses without a website; other countries; recurring plans; more services; better AI models', 'Cold-email rules; AI website builders; service outages; new AI attacks; one wrong email hurts reputation']], [0.5, 0.5], 15, heads=(0, 2))

s = slide('Result / output: expected and actual', 'What was planned against what was delivered.')
table(s, L, T, CW, [['Expected', 'Actual'], ['Five modules with live data', 'Working on the hosted agency; tested'], ['Ledger and daily email', 'Every task in the Sheet; brief at 08:00 Riga'], ['Role-based dashboards', 'Boss, guest (masked), client (own data only), visitors'], ['Security controls of Part D', 'Implemented and evidenced; 14 findings fixed'], ['0 high vulnerabilities, 0 secrets', 'npm audit 0; gitleaks 0'], ['Must and Should features', 'All delivered; payments and domains planned']], [0.45, 0.55], 16)

s = slide('User audience', 'Who uses the system and what each needs.')
table(s, L, T, CW, [['User', 'Needs', 'Gets'], ['The Boss (owner)', 'Control, approvals, one screen', 'Command Center, approvals, audit log, daily brief'], ['Clients (business owners)', 'A website without learning a tool', 'Client dashboard, live studio, bookings, plans'], ['Website visitors', 'Find, book, ask', 'Fast website, booking form, chatbot in their language'], ['Assessor (guest)', 'Try everything safely', 'Guest login with MFA, masked contacts, demo client']], [0.22, 0.33, 0.45], 16)

s = slide('Impact on society', 'How the project helps people and businesses.')
text(s, L, T, CW, CH, ['Small, often family-run businesses get a professional website, booking and a chatbot they would otherwise not have', 'Visitors can book and get answers in their own language at any hour', 'Clients\' and guests\' personal data is protected by design: encryption, separate logins, retention limits, audit', 'Businesses are contacted only after a human has read the message', 'Shows in practice how the OWASP Top 10 for LLM Applications can be addressed in a small product'], 20, bullet=True)

s = slide('Challenges faced', 'Each challenge and how it was solved.')
table(s, L, T, CW, [['Challenge', 'Solution'], ['Map services overloaded', 'Several Overpass servers, then Nominatim'], ['Container loses its disk on deploy', 'Database and generated files in Turso'], ['Photos not matching dish names', 'Photo check by item name before showing a site'], ['Strict CSP blocked by inline scripts', 'All scripts and handlers moved into files'], ['Guest access without exposing real data', 'Server-side masking, guard on switches, made-up demo client'], ['Accidental sends', 'Demo mode, approvals, typed second confirmation checked on the server']], [0.42, 0.58], 15)

s = slide('Future scope', 'Planned next steps.')
text(s, L, T, half, CH, ['Payments with Stripe or Wise', 'Custom domains', 'Spain, Kerala, Dubai, Qatar: languages, currencies, time zones', 'Second model to review emails for factual claims'], 20, bullet=True)
text(s, Inches(6.9), T, Inches(5.8), CH, ['Passkeys / hardware security keys for the owner', 'Persistent, shared lockout counters and alerts', 'Zero-trust, narrowly scoped credentials', 'Paid instance, separate worker, scheduled backups with restore tests'], 20, bullet=True)

s = slide('Conclusion', 'Achievements and what was learned.')
text(s, L, T, CW, CH, ['A hosted agency of 8 AI employees with five modules, client and sales dashboards, a live ledger and a daily email', 'Secured with two-step login, AES-256-GCM at rest, RBAC, audit log, strict headers, human approval and double confirmation', '138 tests, 23 black-box checks, 0 known vulnerabilities, 0 leaked secrets', 'Lesson: the most valuable controls were the simplest. Nothing leaves without the owner, each role sees only what it needs, every action is recorded'], 20, bullet=True)

s = slide('References', 'Key sources; the full list in IEEE style is section 42 of the report.')
text(s, L, T, CW, CH, ['[1] Yao et al., ReAct, ICLR 2023   [2] Greshake et al., Indirect prompt injection, AISec 2023', '[3] Wu et al., AutoGen, 2023   [5] Shostack, Threat Modeling, Wiley 2014', '[6] OWASP Top 10: 2021   [7] OWASP Top 10 for LLM Applications 2025', '[8] NIST SP 800-63B   [9] NIST SP 800-38D (GCM)   [10] NIST AI RMF 1.0', '[11] ISO/IEC 27001:2022   [12] GDPR, Regulation (EU) 2016/679', '[13] RFC 6238 TOTP   [14] RFC 2104 HMAC   [15] RFC 5869 HKDF   [16] RFC 7914 scrypt   [17] RFC 6797 HSTS', '[27] M. Fulton, ai-employees (GitHub, MIT)'], 17)

prs.save(sys.argv[1])
print('slides', len(prs.slides))
