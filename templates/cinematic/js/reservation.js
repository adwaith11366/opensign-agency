/* ==========================================================
   RESERVATIONS
   Shared by the booking form and the chatbot (window.Reservations).

   On a demo site bookings stay in this browser. On a live site they go
   to the agency, which checks them, emails the restaurant to confirm or
   decline, and emails the guest. Only times still free are offered.
   ========================================================== */
(function () {
  const S = window.SITE;
  const KEY = (S.slug || "site") + "_reservations";
  const R = S.reservations || { maxGuests: 10, slotMinutes: 30, lastBookingBeforeClose: 60 };
  S.reservations = R;

  // Demo sites (the owner has not agreed yet) keep bookings in this browser only.
  // A live site sends them to the agency, which passes them to the owner.
  async function sendToServer(booking) {
    if (S.demo || !S.bookingUrl) { await new Promise((r) => setTimeout(r, 900)); return booking; }
    let res;
    try {
      res = await fetch(S.bookingUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: booking.name, email: booking.email, phone: booking.phone, date: booking.date, time: booking.time, guests: booking.guests, notes: booking.notes || "", source: booking.source || "form" }) });
    } catch { throw new Error("The booking did not go through. Please check your connection, or call us."); }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || "The booking did not go through. Please call us instead.");
    // The agency's reference and whether it is confirmed already or waits for the restaurant.
    return { ...booking, id: out.ref || booking.id, status: out.status || "waiting" };
  }
  // The times still free on a date, from the agency (full time slots left out). Null on a demo or offline.
  async function freeSlots(dateStr) {
    if (S.demo || !S.bookingUrl || !dateStr) return null;
    try {
      const res = await fetch(S.bookingUrl.replace("/booking/", "/slots/") + "?date=" + encodeURIComponent(dateStr));
      return res.ok ? (await res.json()).slots : null;
    } catch { return null; }
  }

  /* ---------- helpers ---------- */
  const pad = (n) => String(n).padStart(2, "0");
  const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
  const fromMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const parseDate = (str) => { const [y, m, d] = str.split("-").map(Number); return new Date(y, m - 1, d); };

  function formatTime(hhmm) {
    let [h, m] = hhmm.split(":").map(Number);
    const ap = h >= 12 ? "pm" : "am";
    h = h % 12 || 12;
    return `${h}:${pad(m)} ${ap}`;
  }
  function formatDate(str) {
    return parseDate(str).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  }

  /* Available booking times for a date ("YYYY-MM-DD") */
  function slotsFor(dateStr) {
    if (!dateStr) return [];
    const day = parseDate(dateStr).getDay();
    const h = S.hours[day];
    if (!h) return [];
    const { slotMinutes, lastBookingBeforeClose } = R;
    let start = toMin(h.open);
    const end = toMin(h.close) - lastBookingBeforeClose;
    if (dateStr === todayStr()) {
      const now = new Date();
      const soonest = now.getHours() * 60 + now.getMinutes() + 30;
      while (start < soonest) start += slotMinutes;
    }
    const out = [];
    for (let m = start; m <= end; m += slotMinutes) out.push(fromMin(m));
    return out;
  }

  function list() {
    try { return JSON.parse(localStorage.getItem(KEY)) || memory; } catch { return memory; }
  }
  // Sandboxed pages may not use browser storage: keep bookings in memory then.
  let memory = [];
  function save(all) { memory = all; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* memory only */ } }

  function validate(b) {
    if (!b.date) return "Pick a date.";
    if (b.date < todayStr()) return "That date has already passed.";
    if (!b.time) return "Pick a time.";
    if (!slotsFor(b.date).includes(b.time)) return "That time isn't available. Pick another.";
    const g = Number(b.guests);
    if (!(g >= 1 && g <= R.maxGuests)) return `We take bookings for 1 to ${R.maxGuests} guests.`;
    if (!b.name || b.name.trim().length < 2) return "Add the name for the booking.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email || "")) return "That email address doesn't look right.";
    if ((b.phone || "").replace(/\D/g, "").length < 8) return "Add a phone number we can call.";
    return null;
  }

  async function submit(data) {
    const booking = {
      ...data,
      guests: Number(data.guests),
      id: (S.name || "B").replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase().padEnd(2, "X") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase(),
      created: new Date().toISOString(),
    };
    const err = validate(booking);
    if (err) throw new Error(err);
    const sent = await sendToServer(booking);
    save([...list(), sent]);
    document.dispatchEvent(new CustomEvent("reservation:changed"));
    return sent;
  }

  function cancel(id) {
    save(list().filter((b) => b.id !== id));
    document.dispatchEvent(new CustomEvent("reservation:changed"));
  }

  function describe(b) {
    return `${b.guests} ${b.guests === 1 ? "guest" : "guests"} on ${formatDate(b.date)} at ${formatTime(b.time)}`;
  }

  // What the guest is told after booking: confirmed already, or waiting for the restaurant (by email either way).
  function outcome(b) {
    if (S.demo) return `This is a demo, so nothing was sent to ${S.name}.`;
    return b.status === "confirmed"
      ? `It's confirmed: we've emailed the details to ${b.email}.`
      : `${S.name} has your request. We've emailed you at ${b.email}, and you'll get another email as soon as they confirm.`;
  }

  window.Reservations = { slotsFor, freeSlots, submit, list, cancel, validate, formatTime, formatDate, todayStr, describe, outcome };

  /* ==========================================================
     Booking form UI
     ========================================================== */
  const form = document.getElementById("reserveForm");
  if (!form) return;
  const dateIn = form.elements.date;
  const timeIn = form.elements.time;
  const guestsIn = form.elements.guests;
  const errorEl = document.getElementById("formError");
  const fields = form.querySelector(".reserve__fields");
  const done = document.getElementById("reserveDone");
  const summary = document.getElementById("reserveSummary");
  const btn = form.querySelector('button[type="submit"]');

  dateIn.min = todayStr();
  const max = new Date(); max.setDate(max.getDate() + 60);
  dateIn.max = `${max.getFullYear()}-${pad(max.getMonth() + 1)}-${pad(max.getDate())}`;
  guestsIn.max = R.maxGuests;

  async function fillTimes() {
    let slots = slotsFor(dateIn.value);
    const free = await freeSlots(dateIn.value);
    if (free) slots = slots.filter((t) => free.includes(t));
    const prev = timeIn.value;
    timeIn.innerHTML = slots.length
      ? `<option value="">Choose a time</option>` + slots.map((t) => `<option value="${t}">${formatTime(t)}</option>`).join("")
      : `<option value="">${dateIn.value ? "No times left that day" : "Pick a date first"}</option>`;
    if (slots.includes(prev)) timeIn.value = prev;
  }
  dateIn.addEventListener("change", fillTimes);

  form.querySelectorAll("[data-step]").forEach((b) =>
    b.addEventListener("click", () => {
      const v = Number(guestsIn.value) + Number(b.dataset.step);
      guestsIn.value = Math.min(R.maxGuests, Math.max(1, v));
    })
  );

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorEl.textContent = "";
    const data = Object.fromEntries(new FormData(form));
    const err = validate(data);
    if (err) { errorEl.textContent = err; form.classList.remove("shake"); void form.offsetWidth; form.classList.add("shake"); return; }
    btn.disabled = true;
    btn.classList.add("is-loading");
    try {
      const b = await submit(data);
      summary.textContent = `${describe(b)}, under ${b.name}. Reference ${b.id}. ${outcome(b)}`;
      // The heading says what really happened: confirmed already, or a request waiting for the restaurant.
      const title = document.getElementById("reserveTitle");
      if (title && !S.demo) title.textContent = b.status === "confirmed" ? "You're booked in." : "Request sent.";
      fields.hidden = true;
      done.hidden = false;
    } catch (ex) {
      errorEl.textContent = ex.message;
    } finally {
      btn.disabled = false;
      btn.classList.remove("is-loading");
    }
  });

  document.getElementById("reserveAgain").addEventListener("click", () => {
    form.reset();
    fillTimes();
    done.hidden = true;
    fields.hidden = false;
  });

  /* ---------- "Your bookings" list ---------- */
  const box = document.getElementById("myBookings");
  const ul = document.getElementById("myBookingsList");
  function renderBookings() {
    const upcoming = list().filter((b) => b.date >= todayStr());
    box.hidden = upcoming.length === 0;
    ul.innerHTML = upcoming
      .map((b) => `<li><span>${describe(b)}<small>${b.id} · ${b.name}</small></span><button type="button" data-cancel="${b.id}">Cancel</button></li>`)
      .join("");
  }
  ul.addEventListener("click", (e) => {
    const id = e.target.dataset.cancel;
    if (id) cancel(id);
  });
  document.addEventListener("reservation:changed", renderBookings);
  renderBookings();
  fillTimes();
})();
