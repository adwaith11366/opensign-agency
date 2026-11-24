// Google Apps Script for OpenSign Studio: sends the daily brief and keeps the hosted app awake.
// It can only email the Google account that owns this script.
const SECRET = 'PASTE_MAIL_WEBHOOK_SECRET_HERE';
const APP_URL = 'PASTE_APP_URL_HERE';

function doPost(e) {
  let out;
  try {
    const m = JSON.parse(e.postData.contents);
    if (SECRET.length < 20 || m.secret !== SECRET) throw new Error('wrong secret');
    const to = Session.getEffectiveUser().getEmail();
    MailApp.sendEmail({ to: to, subject: String(m.subject).slice(0, 200), body: String(m.text || ''), htmlBody: String(m.html || ''), name: 'Mara at OpenSign Studio' });
    out = { ok: true, to: to };
  } catch (err) {
    out = { ok: false, error: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// Add a time-driven trigger for this function: every 10 minutes.
function keepAwake() {
  UrlFetchApp.fetch(APP_URL + '/health', { muteHttpExceptions: true });
}
