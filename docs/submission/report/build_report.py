# Assembles Final_Report.md from the report's own sections and the separate documents, in the assignment's order.
import re, os, json
H = os.path.dirname(os.path.abspath(__file__)); D = os.path.dirname(H)
def body(name):
    s = open(os.path.join(D, name + '.md'), encoding='utf8').read()
    return re.sub(r'^---\n.*?\n---\n', '', s, flags=re.S).strip()
def demote(s, n=1):
    return re.sub(r'^(#+) ', lambda m: '#' * (len(m.group(1)) + n) + ' ', s, flags=re.M)
def split_top(s):
    parts = re.split(r'^# ', s, flags=re.M)
    out = {}
    for p in parts[1:]:
        title, _, rest = p.partition('\n'); out[title.strip()] = rest.strip()
    return parts[0].strip(), out
own = lambda f: open(os.path.join(H, f), encoding='utf8').read().strip()
sec = []
cover = os.path.join(H, 'cover.json')
if os.path.exists(cover):
    c = json.load(open(cover, encoding='utf8'))
    sec.append('# 1. Cover page\n\n' + '\n'.join(f'| {k} | {v} |' for k, v in [('Project title', 'OpenSign AI: an autonomous AI agency for small businesses'), ('Student name', c['name']), ('Student ID', c['id']), ('Programme', c['programme']), ('Subject', 'Information Security, Protection and Cryptography'), ('Faculty / supervisor', c['supervisor']), ('University', 'Riga Nordic University'), ('Semester and academic year', c['semester']), ('Submission date', c['date'])]).replace('| Project title', '| Item | Details |\n|---|---|\n| Project title', 1))
sec.append(own('02-06.md'))
sec.append(own('07.md'))
sec.append('# 8. Approved agency proposal\n\n' + demote(body('Agency_Proposal')) + ('\n\n## Proof of lecturer approval\n\n' + open(os.path.join(H, 'approval.md'), encoding='utf8').read().strip() if os.path.exists(os.path.join(H, 'approval.md')) else ''))
sec.append('# 9. Agency plan and team design (7+1 employees)\n\n' + demote(body('Agency_Plan')))
sec.append('# PART B: PRODUCT REQUIREMENTS DOCUMENT\n\n# 10. Product requirements document (PRD)\n\n' + demote(body('PRD')))
sec.append('# PART C: TECHNICAL REQUIREMENTS DOCUMENT\n\n# 11. Technical requirements document (TRD)\n\n' + demote(body('TRD')))
_, sd = split_top(body('Security_and_Cryptography_Design'))
intro = sd.pop('Introduction')
order = [('12. Asset inventory and data classification', 'Asset inventory and data classification')]
sec.append('# PART D: INFORMATION SECURITY AND CRYPTOGRAPHY DESIGN\n\n' + demote(intro, 1).replace('Threat modelling (section 13) is in the separate Threat Model document.', 'Threat modelling is section 13.'))
sec.append('# 12. Asset inventory and data classification\n\n' + demote(sd['Asset inventory and data classification']))
sec.append('# 13. Threat modelling and risk assessment\n\n' + demote(body('Threat_Model')))
for n, t in [(14, 'Authentication and access control'), (15, 'Cryptography implementation'), (16, 'Secrets and credentials management'), (17, 'Application and API security'), (18, 'AI agent security'), (19, 'Data protection and privacy (GDPR)'), (20, 'Logging, monitoring and incident response')]:
    sec.append(f'# {n}. {t}\n\n' + demote(sd[t]))
ui = body('UI_UX_Design')
ui = re.sub(r'(# High-fidelity mockups\n\n.*?)!\[Figure.*?(?=\n# )', lambda m: m.group(1).split('\n\n')[0] + '\n\nThe high-fidelity designs were built directly in HTML and CSS; the finished screens are in section 33. No Figma file was made; the HTML/CSS source in the repository is the design file.\n', ui, flags=re.S)
ui = re.sub(r'Figures 37 to 39 show the phone layouts\.', 'Figures 23 and 24 in section 33 show the phone layouts.', ui)
sec.append('# PART E: UI/UX DESIGN\n\n# 21. UI/UX design\n\n' + demote(ui))
sec.append('# PART F: APPLICATION FLOW\n\n# 22. Application flow\n\n' + demote(body('Application_Flow')))
sec.append('# PART G: SYSTEM ARCHITECTURE AND BACKEND SCHEMA\n\n# 23. System architecture and backend schema diagrams\n\n' + demote(body('Backend_Schema_and_Diagrams')))
ip = body('Implementation_Plan'); a, b = ip.split('# Work packages')
sec.append('# PART H: IMPLEMENTATION PLAN\n\n# 24. Implementation plan\n\n' + demote(a.strip()))
sec.append('# 25. Work packages / project modules\n\n' + demote(b.strip()))
sec.append('# PART I: TECHNICAL IMPLEMENTATION AND ANALYSIS\n\n' + own('26-33.md'))
tr = body('Security_Testing_Report'); t1, rest = tr.split('# Security testing\n', 1); t2, appx = rest.split('# Appendix: all automated test cases', 1)
sec.append('# 34. Testing and validation\n\n' + demote(t1.strip()).replace('The complete list of test cases is in the appendix.', 'The complete list of test cases is in Appendix A.'))
sec.append('# 35. Security testing and validation\n\n' + demote(t2.strip()))
sec.append(own('36-42.md'))
sec.append(own('42.md'))
sec.append('# Appendix A: all automated test cases\n\n' + appx.strip())
doc = '---\ntitle: "OpenSign AI: Final Project Report"\nsubtitle: "Information Security, Protection and Cryptography · Riga Nordic University"\n---\n\n' + '\n\n'.join(sec) + '\n'
# Figure numbers inside included documents would clash with section 33; drop the "Figure N." prefixes there.
doc = re.sub(r'!\[Figure \d+\. Wireframe: ', '![Wireframe: ', doc)
open(os.path.join(D, 'Final_Report.md'), 'w', encoding='utf8').write(doc)
print(len(doc.split()), 'words')
