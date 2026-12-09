/* ==========================================================
   CHATBOT
   A rule-based assistant that runs in the browser with no server.
   It answers questions about hours, location, menu, prices and
   dietary options from js/data.js, and can make a booking through
   window.Reservations.

   Want an AI model instead? Fill in aiReply() below so it calls YOUR
   backend (which holds the API key; never put a key in this file).
   If aiReply returns text, that text is used; if it returns null,
   the built-in rules answer.
   ========================================================== */
(function () {
  const S = window.SITE;
  const R = window.Reservations;

  async function aiReply(/* text, history */) {
    return null;
  }

  /* ---------- Build the widget ---------- */
  const root = document.createElement("div");
  root.className = "chat";
  root.innerHTML = `
    <button class="chat__launcher" aria-label="Open chat" aria-expanded="false">
      <svg class="chat__icon-open" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
      <svg class="chat__icon-close" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      <span class="chat__badge">1</span>
    </button>
    <section class="chat__panel" role="dialog" aria-label="Chat with ${S.name}">
      <header class="chat__head">
        <div class="chat__avatar">${(S.name || "?").trim()[0]}</div>
        <div><strong>${S.name}</strong><span><i></i>Replies instantly</span></div>
        <button class="chat__min" aria-label="Close chat">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>
        </button>
      </header>
      <div class="chat__log" data-native-scroll aria-live="polite"></div>
      <div class="chat__chips"></div>
      <form class="chat__form">
        <input type="text" placeholder="Ask about hours, menu, bookings…" aria-label="Message" autocomplete="off">
        <button aria-label="Send"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/></svg></button>
      </form>
    </section>`;
  document.body.appendChild(root);

  const launcher = root.querySelector(".chat__launcher");
  const log = root.querySelector(".chat__log");
  const chips = root.querySelector(".chat__chips");
  const form = root.querySelector(".chat__form");
  const input = form.querySelector("input");
  const history = [];
  let opened = false;

  function toggle(open) {
    root.classList.toggle("is-open", open);
    launcher.setAttribute("aria-expanded", open);
    if (open) {
      root.querySelector(".chat__badge")?.remove();
      if (!opened) { opened = true; greet(); }
      setTimeout(() => input.focus(), 350);
    }
  }
  launcher.addEventListener("click", () => toggle(!root.classList.contains("is-open")));
  root.querySelector(".chat__min").addEventListener("click", () => toggle(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });
  // Any link/button with data-open-chat opens the assistant
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-open-chat]");
    if (t) { e.preventDefault(); toggle(true); }
  });

  /* ---------- Messages ---------- */
  function add(who, html, isText) {
    const m = document.createElement("div");
    m.className = `msg msg--${who}`;
    const b = document.createElement("div");
    b.className = "msg__bubble";
    if (isText) b.textContent = html; else b.innerHTML = html;
    m.appendChild(b);
    log.appendChild(m);
    log.scrollTop = log.scrollHeight;
    history.push({ role: who === "me" ? "user" : "assistant", content: b.textContent });
  }

  function typing(ms) {
    const t = document.createElement("div");
    t.className = "msg msg--bot msg--typing";
    t.innerHTML = `<div class="msg__bubble"><span></span><span></span><span></span></div>`;
    log.appendChild(t);
    log.scrollTop = log.scrollHeight;
    return new Promise((r) => setTimeout(() => { t.remove(); r(); }, ms));
  }

  async function bot(html, options) {
    const plain = html.replace(/<[^>]+>/g, "");
    await typing(Math.min(1400, 350 + plain.length * 12));
    add("bot", html);
    setChips(options || []);
  }

  function setChips(list) {
    chips.innerHTML = "";
    list.forEach((label) => {
      const c = document.createElement("button");
      c.type = "button";
      c.textContent = label;
      c.addEventListener("click", () => handle(label));
      chips.appendChild(c);
    });
  }

  const L = Object.assign({ book: "Book a table", booking: "a table", menu: "menu" }, S.labels || {});
  const F = S.facts || {};
  const BOOK = S.takesBookings === false ? [] : [L.book];
  const MAIN_CHIPS = [...BOOK, "Opening hours", `See the ${L.menu}`, "Where are you?", F.vegan ? "Vegan options" : null].filter(Boolean);

  function greet() {
    const h = new Date().getHours();
    const part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    bot(`${part}! I'm the ${S.name} assistant. ${S.takesBookings === false ? "I can" : `I can book ${L.booking} for you or`} answer questions about the ${L.menu}, hours and location.${S.demo ? " This is a demo site, so bookings here are not sent." : ""}`, MAIN_CHIPS);
  }

  /* ---------- Knowledge ---------- */
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  function hoursText() {
    const today = new Date().getDay();
    const t = S.hours[today];
    const rows = [1, 2, 3, 4, 5, 6, 0]
      .map((d) => {
        const h = S.hours[d];
        const txt = h ? `${R.formatTime(h.open)} – ${R.formatTime(h.close)}` : "Closed";
        return `<li${d === today ? ' class="is-today"' : ""}><span>${DAYS[d]}</span><span>${txt}</span></li>`;
      })
      .join("");
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    let status = "We're closed today.";
    if (t) {
      const [oh, om] = t.open.split(":").map(Number), [ch, cm] = t.close.split(":").map(Number);
      if (nowMin < oh * 60 + om) status = `We open today at ${R.formatTime(t.open)}.`;
      else if (nowMin < ch * 60 + cm) status = `We're open now until ${R.formatTime(t.close)}.`;
      else status = "We've closed for today.";
    }
    return `${status}<ul class="msg__hours">${rows}</ul>`;
  }

  const allItems = () => S.menu.flatMap((c) => c.items.map((i) => ({ ...i, category: c.category })));
  const money = (n) => (n == null || n === "" ? "a price you can ask about" : (S.currency || "€") + (Number.isInteger(n) ? n : Number(n).toFixed(2)));

  function findItem(text) {
    const t = text.toLowerCase();
    return allItems()
      .filter((i) => {
        const n = i.name.toLowerCase();
        return t.includes(n) || n.split(/\s+/).filter((w) => w.length > 3).some((w) => t.includes(w));
      })
      .sort((a, b) => b.name.length - a.name.length);
  }

  function menuText(category) {
    const cats = category ? S.menu.filter((c) => c.category.toLowerCase() === category.toLowerCase()) : S.menu;
    return cats
      .map((c) => `<strong>${c.category}</strong><ul class="msg__menu">${c.items.map((i) => `<li><span>${i.name}</span><span>${money(i.price)}</span></li>`).join("")}</ul>`)
      .join("");
  }

  /* ---------- Booking conversation ---------- */
  let flow = null; // { step, data }

  function upcomingDates(n = 5) {
    const out = [];
    const d = new Date();
    for (let i = 0; out.length < n && i < 14; i++) {
      const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (R.slotsFor(s).length) out.push(s);
      d.setDate(d.getDate() + 1);
    }
    return out;
  }
  const dateLabel = (s) => (s === R.todayStr() ? "Today" : new Date(s + "T00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }));

  function parseDate(text) {
    const t = text.toLowerCase().trim();
    const base = new Date(); base.setHours(0, 0, 0, 0);
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    // A chip label we produced
    const chip = upcomingDates(14).find((s) => dateLabel(s).toLowerCase() === t);
    if (chip) return chip;
    if (/\btoday\b|\btonight\b/.test(t)) return iso(base);
    if (/\btomorrow\b/.test(t)) { base.setDate(base.getDate() + 1); return iso(base); }
    const di = DAYS.findIndex((d) => t.includes(d.toLowerCase()) || t.includes(d.slice(0, 3).toLowerCase() + " ") || t === d.slice(0, 3).toLowerCase());
    if (di >= 0) { let add = (di - base.getDay() + 7) % 7; if (add === 0) add = 7; base.setDate(base.getDate() + add); return iso(base); }
    let m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    m = t.match(/\b(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\b/); // day/month (AU)
    if (m) {
      const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : base.getFullYear();
      const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
      if (!m[3] && d < base) d.setFullYear(y + 1);
      return iso(d);
    }
    const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})/) || t.match(/\b([a-z]{3})[a-z]*\s+(\d{1,2})/);
    if (m) {
      const [day, mon] = /\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
      const mi = MONTHS.indexOf(mon.slice(0, 3));
      if (mi >= 0) { const d = new Date(base.getFullYear(), mi, Number(day)); if (d < base) d.setFullYear(d.getFullYear() + 1); return iso(d); }
    }
    return null;
  }

  function parseTime(text, slots) {
    const t = text.toLowerCase().replace(/\s+/g, "");
    const chip = slots.find((s) => R.formatTime(s).replace(/\s+/g, "") === t);
    if (chip) return chip;
    if (/noon|midday/.test(t)) return slots.includes("12:00") ? "12:00" : null;
    const m = t.match(/(\d{1,2})(?:[:.](\d{2}))?(am|pm)?/);
    if (!m) return null;
    let h = Number(m[1]); const min = Number(m[2] || 0);
    if (m[3] === "pm" && h < 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
    if (!m[3] && h < 6) h += 12; // "2" means 2pm at a cafe
    const want = h * 60 + min;
    let best = null, bestDiff = 1e9;
    slots.forEach((s) => { const [sh, sm] = s.split(":").map(Number); const d = Math.abs(sh * 60 + sm - want); if (d < bestDiff) { bestDiff = d; best = s; } });
    return bestDiff <= 30 ? best : null;
  }

  async function startBooking(text) {
    flow = { step: "date", data: { guests: 2 } };
    // Pick up details already in the first message ("table for 4 tomorrow at 9")
    const d = parseDate(text || "");
    if (d && R.slotsFor(d).length) flow.data.date = d;
    const g = (text || "").match(/(?:for|party of|table for)\s*(\d{1,2})|(\d{1,2})\s*(?:people|guests|pax|of us)/i);
    if (g) { flow.data.guests = Number(g[1] || g[2]); flow.data.guestsGiven = true; }
    if (flow.data.date) {
      const tm = /\bat\s*\d|\d\s*(am|pm)|\d[:.]\d\d|noon|midday/i.test(text) ? parseTime(text.replace(/for\s*\d+|\d+\s*(people|guests|pax)/gi, ""), R.slotsFor(flow.data.date)) : null;
      if (tm) { flow.data.time = tm; return askGuests(); }
      return askTime();
    }
    flow.step = "date";
    return bot("Lovely. Which day would you like to come in?", upcomingDates().map(dateLabel).concat("Cancel"));
  }

  function askTime() {
    flow.step = "time";
    const slots = R.slotsFor(flow.data.date);
    if (!slots.length) { flow.step = "date"; return bot(`There are no times left on ${R.formatDate(flow.data.date)}. Try another day?`, upcomingDates().map(dateLabel).concat("Cancel")); }
    // Spread the suggestions across the day
    const pick = slots.filter((_, i) => i % Math.ceil(slots.length / 6) === 0).slice(0, 6);
    return bot(`${R.formatDate(flow.data.date)}. What time suits you? We take bookings from ${R.formatTime(slots[0])} to ${R.formatTime(slots[slots.length - 1])}.`, pick.map(R.formatTime).concat("Cancel"));
  }
  function askGuests() {
    if (flow.data.guestsGiven) return askName();
    flow.step = "guests";
    return bot(`${R.formatTime(flow.data.time)} it is. How many people?`, ["1", "2", "3", "4", "5", "6", "Cancel"]);
  }
  function askName() { flow.step = "name"; return bot("What name should the booking be under?", ["Cancel"]); }
  function askEmail() { flow.step = "email"; return bot(`Thanks, ${flow.data.name.split(" ")[0]}. What's your email for the confirmation?`, ["Cancel"]); }
  function askPhone() { flow.step = "phone"; return bot("And a phone number, in case we need to reach you?", ["Cancel"]); }
  function askConfirm() {
    flow.step = "confirm";
    const b = flow.data;
    return bot(`Here's your booking:<div class="msg__card"><strong>${b.guests} ${b.guests == 1 ? "guest" : "guests"}</strong><span>${R.formatDate(b.date)} at ${R.formatTime(b.time)}</span><span>${escapeHtml(b.name)} · ${escapeHtml(b.email)} · ${escapeHtml(b.phone)}</span></div>Shall I confirm it?`, ["Yes, confirm", "Change time", "Cancel"]);
  }

  async function bookingStep(text) {
    const t = text.trim();
    if (/^(cancel|stop|never ?mind|quit)$/i.test(t)) { flow = null; return bot("No problem, I've stopped the booking. Anything else?", MAIN_CHIPS); }
    const d = flow.data;
    switch (flow.step) {
      case "date": {
        const date = parseDate(t);
        if (!date) return bot("Sorry, I didn't catch the date. Try something like \"Saturday\", \"tomorrow\" or \"14/12\".", upcomingDates().map(dateLabel).concat("Cancel"));
        if (date < R.todayStr()) return bot("That date has already passed. Which day would you like?", upcomingDates().map(dateLabel).concat("Cancel"));
        d.date = date;
        return askTime();
      }
      case "time": {
        const tm = parseTime(t, R.slotsFor(d.date));
        if (!tm) return bot("That time isn't available. Pick one of these, or type a time like \"9:30am\".", R.slotsFor(d.date).slice(0, 6).map(R.formatTime).concat("Cancel"));
        d.time = tm;
        return askGuests();
      }
      case "guests": {
        const n = Number((t.match(/\d+/) || [])[0]);
        if (!n) return bot("How many people? Just the number is fine.", ["1", "2", "3", "4", "5", "6"]);
        if (n > S.reservations.maxGuests) return bot(`For groups over ${S.reservations.maxGuests}, please call us on ${S.phone} and we'll set something up. How many for this booking?`, ["Cancel"]);
        d.guests = n;
        return askName();
      }
      case "name":
        if (t.length < 2) return bot("What name should the booking be under?");
        d.name = t;
        return askEmail();
      case "email":
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return bot("That email doesn't look right. Could you check it?", ["Cancel"]);
        d.email = t;
        return askPhone();
      case "phone":
        if (t.replace(/\D/g, "").length < 8) return bot("Could you add the full phone number?", ["Cancel"]);
        d.phone = t;
        return askConfirm();
      case "confirm":
        if (/change.*time|different time/i.test(t)) return askTime();
        if (/^(y|yes|yep|yeah|sure|ok|okay|confirm|yes, confirm|please)\b/i.test(t)) {
          await typing(700);
          try {
            const b = await R.submit({ ...d, notes: "Booked via chat", source: "chatbot" });
            flow = null;
            return bot(`${b.status === "confirmed" || S.demo ? "Done! You're booked in" : "Thank you! Your request is sent"}: ${R.describe(b)}. Your reference is <strong>${escapeHtml(b.id)}</strong>. ${escapeHtml(R.outcome(b))}`, ["Opening hours", "Where are you?", "See the menu"]);
          } catch (ex) {
            flow.step = "date";
            return bot(`${ex.message} Let's try another day.`, upcomingDates().map(dateLabel).concat("Cancel"));
          }
        }
        return bot("Shall I confirm it?", ["Yes, confirm", "Change time", "Cancel"]);
    }
  }

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- Intent matching ---------- */
  const has = (t, ...words) => words.some((w) => new RegExp(`\\b${w}`, "i").test(t));

  async function answer(text) {
    const t = text.toLowerCase();

    if (has(t, "book", "reserv", "table for", "seat", "appointment")) {
      if (S.takesBookings === false) return bot(`${S.name} doesn't take bookings online. ${S.orderUrl ? `<a href="${S.orderUrl}" target="_blank" rel="noopener">Order online</a> or call` : "Please call"} ${S.phone || "them"}.`, MAIN_CHIPS);
      return startBooking(text);
    }
    if (has(t, "my booking", "cancel my", "upcoming")) {
      const mine = R.list().filter((b) => b.date >= R.todayStr());
      if (!mine.length) return bot("I can't see any bookings on this device. Want to make one?", BOOK);
      return bot(`Your bookings:<ul class="msg__menu">${mine.map((b) => `<li><span>${R.describe(b)}</span><span>${b.id}</span></li>`).join("")}</ul>You can cancel them in the reservations section.`, MAIN_CHIPS);
    }
    if (has(t, "hour", "open", "close", "when")) return bot(hoursText(), [...BOOK, "Where are you?"]);
    if (has(t, "where", "address", "locat", "direction", "find you", "map")) return bot(`We're at ${S.address}. <a href="${S.mapsUrl}" target="_blank" rel="noopener">Open in Google Maps</a>.${F.parking ? " " + F.parking : ""}`, ["Opening hours", ...BOOK]);
    if (has(t, "park")) return bot(F.parking || `I don't know about parking there. Please call ${S.phone || "the business"}.`, MAIN_CHIPS);
    if (has(t, "vegan", "vegetarian", "gluten", "dairy", "allerg", "coeliac", "celiac", "milk")) {
      const tagged = allItems().filter((i) => (i.tags || []).some((g) => /^(VG|GF)/.test(g)));
      if (!tagged.length) return bot(`${F.vegan || "I don't have that information."} Please ask staff about allergies${S.phone ? ` or call ${S.phone}` : ""}.`, MAIN_CHIPS);
      return bot(`${F.vegan ? F.vegan + " " : ""}Items marked vegan or gluten free:<ul class="msg__menu">${tagged.map((i) => `<li><span>${i.name}</span><span>${i.tags.join(", ")}</span></li>`).join("")}</ul>Tell staff about allergies when you order.`, MAIN_CHIPS);
    }
    const items = findItem(t);
    if (items.length && has(t, "price", "cost", "how much", "much", "do you", "have", "sell") || (items.length && t.split(" ").length <= 4)) {
      const i = items[0];
      return bot(`<strong>${i.name}</strong> is ${money(i.price)}. ${i.desc}${i.tags ? ` (${i.tags.join(", ")})` : ""}`, [`See the ${L.menu}`, ...BOOK]);
    }
    if (has(t, "menu", "food", "eat", "drink", "coffee", "breakfast", "pastr", "price", "service", L.menu)) {
      const cat = S.menu.find((c) => t.trim() === c.category.toLowerCase()) ||
        [...S.menu].sort((a, b) => b.category.length - a.category.length).find((c) => t.includes(c.category.toLowerCase()));
      return bot(menuText(cat && cat.category) + `<a href="#menu" class="msg__link">See the full menu on the page</a>`, S.menu.map((c) => c.category).concat(BOOK));
    }
    const cat = S.menu.find((c) => t.trim() === c.category.toLowerCase());
    if (cat) return bot(menuText(cat.category), S.menu.map((c) => c.category).concat(BOOK));
    if (has(t, "wifi", "wi-fi", "laptop", "work from", "power")) return bot(F.wifi || `I don't know about wifi. Please call ${S.phone || "the business"}.`, MAIN_CHIPS);
    if (has(t, "dog", "pet")) return bot(F.dogs || `I don't know if pets are welcome. Please call ${S.phone || "the business"}.`, MAIN_CHIPS);
    if (has(t, "kid", "child", "pram", "high chair", "wheelchair", "access")) return bot(F.access || `I don't know the details. Please call ${S.phone || "the business"}.`, MAIN_CHIPS);
    if (has(t, "phone", "call", "email", "contact")) return bot([S.phone && `Call ${S.phone}`, S.email && `email <a href="mailto:${S.email}">${S.email}</a>`].filter(Boolean).join(" or ") + "." || "Please visit us in person.", MAIN_CHIPS);
    if (has(t, "instagram", "tiktok", "facebook", "social", "youtube", "follow")) {
      if (!S.socials.length) return bot("I don't have social pages to share.", MAIN_CHIPS);
    return bot(`Find us${S.handle ? " as " + S.handle : ""}: ${S.socials.map((s) => `<a href="${s.url}" target="_blank" rel="noopener">${s.label}</a>`).join(" · ")}`, MAIN_CHIPS);
    }
    if (F.retail && has(t, "buy", "retail", "take home", "shop")) return bot(F.retail, MAIN_CHIPS);
    if (has(t, "thank", "cheers") || /\bta\b/.test(t)) return bot("You're welcome! Anything else?", MAIN_CHIPS);
    if (has(t, "hi", "hello", "hey", "morning", "afternoon")) return bot("Hi! What can I help with?", MAIN_CHIPS);
    return bot(`I'm not sure about that one. I can help with bookings, the menu, hours and directions, or you can call us on ${S.phone}.`, MAIN_CHIPS);
  }

  let busy = false;
  async function handle(text) {
    if (!text.trim() || busy) return;
    busy = true;
    setChips([]);
    add("me", text, true);
    try {
      if (flow) await bookingStep(text);
      else {
        const ai = await aiReply(text, history);
        if (ai) await bot(escapeHtml(ai), MAIN_CHIPS);
        else await answer(text);
      }
    } finally {
      busy = false;
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = input.value;
    input.value = "";
    handle(v);
  });

  // Nudge: show the launcher badge after a short while
  setTimeout(() => root.classList.add("has-nudge"), 6000);
})();
