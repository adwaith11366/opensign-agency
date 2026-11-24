# Google setup: ledger sheet and daily email

This takes about 15 minutes. You do every step yourself in your own Google account; the code only reads the keys from `.env`.

## 1. Create the ledger sheet

1. Go to sheets.google.com and create a blank spreadsheet. Name it `OpenSign Studio Ledger`.
2. Copy the ID from its URL, the part between `/d/` and `/edit`:
   `https://docs.google.com/spreadsheets/d/THIS_PART/edit`
3. In the project folder, copy `.env.example` to `.env` and paste the ID after `LEDGER_SHEET_ID=`.

## 2. Create a service account (the agency's robot user for Sheets)

1. Open console.cloud.google.com and create a project, for example `opensign-agency`.
2. Go to APIs & Services > Library, search for Google Sheets API, and click Enable.
3. Go to IAM & Admin > Service Accounts > Create service account. Name it `ledger-bot`. Skip the optional role steps.
4. Open the new service account > Keys > Add key > Create new key > JSON. A `.json` file downloads.
5. Move that file into the project folder and rename it `service-account.json`. It is already in `.gitignore`, so it won't be committed.
6. Open the file and copy the `client_email` value (it ends in `iam.gserviceaccount.com`).

## 3. Share the sheet

1. In the sheet, click Share, paste the service account's `client_email`, give it Editor, and untick "Notify people".
2. For the lecturer: Share > General access > Anyone with the link > Viewer. Copy that link for your submission.

## 4. Gmail app password (for sending the brief)

1. Your Google account needs 2-Step Verification on: myaccount.google.com/security.
2. Go to myaccount.google.com/apppasswords, create an app password named `OpenSign brief`, and copy the 16 characters.
3. In `.env`, fill in `GMAIL_USER` (your Gmail address), `GMAIL_APP_PASSWORD` (the 16 characters) and `BRIEF_TO` (where the brief should arrive; leave empty to send to yourself).

Keep the app password private. If it leaks, delete it on the same page and make a new one.

## 5. Run it

```powershell
npm install
npm run setup:sheet
npm run task:add -- --agent Andris --desc "Find 20 cafes in Old Riga with no website" --priority High --deadline 2026-11-25
npm run task:update -- --id OS-0001 --status "In Progress"
npm run brief:preview
npm run brief
```

`setup:sheet` creates the `Ledger` tab with headers, dropdowns and status colours. `brief:preview` writes `out/brief.html` without sending. `brief` sends the email.

## For hosting later

Hosting platforms can't read a key file from your disk. Turn the key into one line and paste it into the platform's `GOOGLE_SERVICE_ACCOUNT_BASE64` variable:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("service-account.json")) | Set-Clipboard
```
