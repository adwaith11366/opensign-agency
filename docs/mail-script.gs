// Google Apps Script for OpenSign AI: daily brief, approved client emails, their replies, and keep-awake.
// Make this script while signed in to the company Gmail: client emails go out from that address,
// and the replies to them are read from that inbox.
const SECRET = 'PASTE_MAIL_WEBHOOK_SECRET_HERE';
const APP_URL = 'PASTE_APP_URL_HERE';
// Your own address: the daily brief and test emails go here. Leave empty to use the company inbox.
const BOSS_EMAIL = '';

// false = TEST MODE: every client email goes to you instead of the client.
// Change to true only when you are ready to write to real businesses.
const LIVE = false;
const DAILY_LIMIT = 5; // client emails per day, whatever the app asks for
const LABEL = 'OpenSign'; // the script only ever reads conversations it started, which carry this label

function doPost(e) {
  let out;
  try {
    const m = JSON.parse(e.postData.contents);
    if (SECRET.length < 20 || m.secret !== SECRET) throw new Error('wrong secret');
    if (m.action === 'send') out = sendClient(m);
    else if (m.action === 'replies') out = readReplies();
    else if (m.action === 'status') out = { live: LIVE, limit: DAILY_LIMIT, sentToday: sentToday(), from: owner() };
    else out = sendBrief(m);
    out.ok = true;
  } catch (err) {
    out = { ok: false, error: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function owner() {
  return Session.getEffectiveUser().getEmail();
}

function boss() {
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(BOSS_EMAIL) ? BOSS_EMAIL : owner();
}

function sendBrief(m) {
  MailApp.sendEmail({ to: boss(), subject: String(m.subject).slice(0, 200), body: String(m.text || ''), htmlBody: String(m.html || ''), name: 'Mara at OpenSign AI' });
  return { to: boss() };
}

function dayKey() {
  return 'day-' + Utilities.formatDate(new Date(), 'Europe/Riga', 'yyyy-MM-dd');
}

function sentToday() {
  return Number(PropertiesService.getScriptProperties().getProperty(dayKey()) || 0);
}

// Sends one approved message. The same key never sends twice.
// direct: a client's own login, which the Boss asked for; it goes to that address even in test mode.
function sendClient(m) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties();
    const id = String(m.key).replace(/[^0-9]/g, '');
    const real = LIVE || m.direct === true;
    const key = (real ? 'out-' : 'tst-') + id;
    if (!id) throw new Error('missing key');
    const before = props.getProperty(key);
    if (before === 'started') throw new Error('this message may already have been sent; check your Sent folder');
    if (before) return JSON.parse(before);
    if (sentToday() >= DAILY_LIMIT) throw new Error('daily limit of ' + DAILY_LIMIT + ' client emails reached');
    const wanted = String(m.to || '').trim();
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(wanted)) throw new Error('bad recipient address');
    const to = real ? wanted : boss();
    const subject = (real ? '' : '[TEST for ' + wanted + '] ') + String(m.subject).replace(/[\r\n]+/g, ' ').slice(0, 180);
    const text = String(m.text || '').slice(0, 8000);
    if (!text) throw new Error('empty message');
    const opts = { name: 'OpenSign AI' };
    let draft;
    const thread = LIVE && m.threadId ? GmailApp.getThreadById(String(m.threadId)) : null;
    if (thread && hasLabel(thread)) {
      const last = thread.getMessages().filter(function (x) { return !x.isDraft() && x.getFrom().indexOf(owner()) < 0; }).pop();
      if (!last) throw new Error('nobody has replied in that conversation yet');
      if (last.getFrom().toLowerCase().indexOf(wanted.toLowerCase()) < 0) throw new Error('the last reply came from a different address than the lead; answer it in Gmail');
      draft = last.createDraftReply(text, opts);
    } else {
      draft = GmailApp.createDraft(to, subject, text, opts);
    }
    props.setProperty(key, 'started');
    const sent = draft.send();
    const t = sent.getThread();
    t.addLabel(GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL));
    const result = { to: to, test: !real, threadId: t.getId(), messageId: sent.getId() };
    props.setProperty(key, JSON.stringify(result));
    props.setProperty(dayKey(), String(sentToday() + 1));
    return result;
  } finally {
    lock.releaseLock();
  }
}

function hasLabel(thread) {
  return thread.getLabels().some(function (l) { return l.getName() === LABEL; });
}

// Messages in our own labelled conversations that this script did not send.
function readReplies() {
  const label = GmailApp.getUserLabelByName(LABEL);
  if (!label) return { replies: [], from: owner() };
  const all = PropertiesService.getScriptProperties().getProperties();
  const mine = {};
  Object.keys(all).forEach(function (k) {
    if (/^(out|tst)-/.test(k) && all[k] !== 'started') mine[JSON.parse(all[k]).messageId] = true;
  });
  const cutoff = Date.now() - 14 * 864e5;
  const replies = [];
  label.getThreads(0, 50).forEach(function (t) {
    t.getMessages().forEach(function (x) {
      if (mine[x.getId()] || x.isDraft() || x.isInTrash() || x.getDate().getTime() < cutoff) return;
      if (LIVE && x.getFrom().indexOf(owner()) >= 0) return;
      replies.push({ messageId: x.getId(), threadId: t.getId(), from: x.getFrom(), at: x.getDate().toISOString(), text: x.getPlainBody().slice(0, 6000) });
    });
  });
  return { replies: replies, from: owner() };
}

// Add a time-driven trigger for this function: every 10 minutes.
// While Render is redeploying or waking up, the address does not answer for a minute or two. That is
// normal, so it is skipped quietly instead of failing (a failure makes Google email you an error report).
function keepAwake() {
  try {
    UrlFetchApp.fetch(APP_URL + '/health', { muteHttpExceptions: true });
  } catch (e) {
    console.log('The app did not answer this time: ' + e.message);
  }
}
