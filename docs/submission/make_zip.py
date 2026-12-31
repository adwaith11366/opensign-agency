# Packs the submission ZIP in the folder structure of Part N:
#   ISPC_Project_StudentName_StudentID/01_Report ... 08_Credentials, README.md
#
# python3 docs/submission/make_zip.py --name "First_Last" --id 12345 --built OUT --private PRIVATE --db DBDIR \
#     [--approval approval.pdf] [--video https://drive...] [--evidence EVIDENCE_DIR] [--dest DIR]
#
# --built:    folder with the built documents (PDF, DOCX, PPTX)
# --private:  folder with Credentials_and_Access.pdf and .env (never in the repository)
# --db:       folder with agency.db (demo data) and ledger-export.csv
# --evidence: optional folder with the hosted-system evidence (email_evidence/, security_evidence/, screenshots/)

import argparse, os, shutil, subprocess, sys, zipfile

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SUB = os.path.join(REPO, 'docs', 'submission')
a = argparse.ArgumentParser()
for k in ['name', 'id', 'built', 'private', 'db']: a.add_argument('--' + k, required=True)
a.add_argument('--approval'); a.add_argument('--video'); a.add_argument('--evidence'); a.add_argument('--dest', default='.')
args = a.parse_args()

base = f'ISPC_Project_{args.name}_{args.id}'
root = os.path.join(os.path.abspath(args.dest), base)
shutil.rmtree(root, ignore_errors=True)
d = lambda *p: os.makedirs(os.path.join(root, *p), exist_ok=True) or os.path.join(root, *p)
cp = lambda src, *dst: shutil.copy2(src, os.path.join(root, *dst))
warn = []

# 01 Report
d('01_Report')
for ext in ['pdf', 'docx']: cp(os.path.join(args.built, f'Final_Project_Report.{ext}'), '01_Report', f'Final_Project_Report.{ext}')

# 02 Documentation
d('02_Documentation')
docs = {'Agency_Plan': 'Agency_Plan', 'PRD': 'PRD', 'TRD': 'TRD', 'Security_and_Cryptography_Design': 'Security_and_Cryptography_Design',
        'Threat_Model': 'Threat_Model', 'UI_UX_Design': 'UI_UX_Design', 'Application_Flow': 'Application_Flow',
        'Backend_Schema_and_Diagrams': 'Backend_Schema_and_Diagrams', 'Implementation_Plan': 'Implementation_Plan', 'Security_Testing_Report': 'Security_Testing_Report'}
for src, dst in docs.items(): cp(os.path.join(args.built, src + '.pdf'), '02_Documentation', dst + '.pdf')
proposal = os.path.join(args.built, 'Agency_Proposal.pdf')
if args.approval:
    subprocess.run(['pdfunite', proposal, os.path.abspath(args.approval), os.path.join(root, '02_Documentation', 'Agency_Proposal_Approved.pdf')], check=True)
else:
    cp(proposal, '02_Documentation', 'Agency_Proposal.pdf'); warn.append('No --approval given: 02_Documentation has Agency_Proposal.pdf without the proof of approval.')
with open(os.path.join(root, '02_Documentation', 'Figma_and_design_files.txt'), 'w') as f:
    f.write('No Figma file was made. The high-fidelity designs were built in HTML/CSS; the source is in 03_Source_Code/public and\n'
            'templates/, the wireframes and screenshots are in 05_Images, and UI_UX_Design.pdf describes the design system.\n')

# 03 Source code: the committed repository, without the large generated images (they are in 05_Images)
src = d('03_Source_Code')
tar = subprocess.run(['git', '-C', REPO, 'archive', '--format=tar', 'HEAD'], check=True, capture_output=True).stdout
subprocess.run(['tar', '-x', '-C', src], input=tar, check=True)
for heavy in ['docs/submission/screens', 'docs/submission/diagrams/png', 'docs/submission/wireframes', 'docs/submission/evidence']:
    shutil.rmtree(os.path.join(src, heavy), ignore_errors=True)
for secret in ['.env', 'service-account.json']:
    assert not os.path.exists(os.path.join(src, secret)), f'{secret} must not be in the source code folder'
with open(os.path.join(src, 'STRUCTURE.md'), 'w') as f:
    f.write('# Where the parts named in the assignment are\n\n'
            '| Assignment folder | In this project |\n|---|---|\n'
            '| dashboard/ (frontend) | `public/` (Boss Command Center, client page, sign-in pages), `templates/cinematic/` (websites) |\n'
            '| backend/ | `server.js`, `src/server/`, `src/workflow/`, `src/db/`, `src/security/`, `src/reports/` |\n'
            '| agents/ (ai-employees configuration) | `employees/<name>/` (installed kits, each with `.installed.json`), `src/config/employees.js`, `src/employees/` |\n'
            '| automation/ (Sheets, Email, Dashboard, Chat bridges) | `src/bridges/` (Sheets, email), `src/ledger/` (ledger sync), `src/chat/` (chat), `docs/mail-script.gs` (Gmail script) |\n'
            '| .installed.json | `employees/mara/.installed.json` and one for each of the other 7 employees |\n'
            '| configuration files | `package.json`, `package-lock.json`, `render.yaml`, `.github/workflows/`, `.env.example` |\n')

# 04 Database
d('04_Database')
for f in ['agency.db', 'ledger-export.csv']: cp(os.path.join(args.db, f), '04_Database', f)

# 05 Images
for sub in ['screenshots', 'diagrams', 'wireframes_and_mockups', 'email_evidence', 'security_evidence']: d('05_Images', sub)
for f in os.listdir(os.path.join(SUB, 'screens')): cp(os.path.join(SUB, 'screens', f), '05_Images', 'screenshots', f)
for f in os.listdir(os.path.join(SUB, 'diagrams', 'png')): cp(os.path.join(SUB, 'diagrams', 'png', f), '05_Images', 'diagrams', f)
for f in os.listdir(os.path.join(SUB, 'wireframes')): cp(os.path.join(SUB, 'wireframes', f), '05_Images', 'wireframes_and_mockups', f)
for f in os.listdir(os.path.join(SUB, 'evidence')): cp(os.path.join(SUB, 'evidence', f), '05_Images', 'security_evidence', f)
if args.evidence:
    for sub in os.listdir(args.evidence):
        p = os.path.join(args.evidence, sub)
        if os.path.isdir(p): shutil.copytree(p, os.path.join(root, '05_Images', sub), dirs_exist_ok=True)
if not os.listdir(os.path.join(root, '05_Images', 'email_evidence')): warn.append('05_Images/email_evidence is empty: add the daily email screenshots (3 days).')

# 06 Presentation
d('06_Presentation')
for ext in ['pptx', 'pdf']: cp(os.path.join(args.built, f'Presentation.{ext}'), '06_Presentation', f'Presentation.{ext}')

# 07 Video
d('07_Video')
with open(os.path.join(root, '07_Video', 'Google_Drive_Link.txt'), 'w') as f: f.write((args.video or '') + '\n')
if not args.video: warn.append('No --video given: 07_Video/Google_Drive_Link.txt is empty.')

# 08 Credentials (only here)
d('08_Credentials')
cp(os.path.join(args.private, 'Credentials_and_Access.pdf'), '08_Credentials', 'Credentials_and_Access.pdf')
cp(os.path.join(args.private, '.env'), '08_Credentials', '.env')

# README
cp(os.path.join(REPO, 'README.md'), 'README.md')

# ZIP
zpath = os.path.join(os.path.abspath(args.dest), base + '.zip')
with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED) as z:
    for folder, _, files in os.walk(root):
        for f in files:
            full = os.path.join(folder, f); z.write(full, os.path.relpath(full, os.path.dirname(root)))
print(zpath, round(os.path.getsize(zpath) / 1e6, 1), 'MB')
for w in warn: print('WARNING:', w)
