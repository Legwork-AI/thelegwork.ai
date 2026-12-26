/* Book a free demo (/book-demo/). Shows the free times held by the app server,
   takes the visitor's details and posts the booking; the server puts the demo
   on the calendar and Google sends the invitation. External file only
   (CSP-clean); no framework. All times are India Standard Time. */
(function () {
  "use strict";

  var form = document.getElementById("bd-form");
  if (!form) return;
  var API = (form.getAttribute("data-api") || "https://app.thelegwork.ai").replace(/\/+$/, "");

  var grid = document.getElementById("bd-grid");
  var monthLabel = document.getElementById("bd-month");
  var prev = document.getElementById("bd-prev");
  var next = document.getElementById("bd-next");
  var timesBox = document.getElementById("bd-times");
  var timesLabel = document.getElementById("bd-times-label");
  var addressRow = document.getElementById("bd-address");
  var summary = document.getElementById("bd-summary");
  var errorBox = document.getElementById("bd-error");
  var submit = document.getElementById("bd-submit");
  var done = document.getElementById("bd-done");

  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  var state = { mode: "online", month: "", today: "", lastDate: "", days: {}, date: "", time: "", minutes: 45, skipped: false, busy: false };
  var request = 0;

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function parts(date) { var p = date.split("-"); return { y: +p[0], m: +p[1], d: +p[2] }; }
  function weekday(date) { var p = parts(date); return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); }
  function niceDate(date) { var p = parts(date); return DAYS[weekday(date)] + ", " + p.d + " " + MONTHS[p.m - 1] + " " + p.y; }
  function niceTime(t) { var h = +t.slice(0, 2), m = t.slice(3); return ((h + 11) % 12 + 1) + ":" + m + (h < 12 ? " am" : " pm"); }
  function shiftMonth(month, by) {
    var y = +month.slice(0, 4), m = +month.slice(5) - 1 + by;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + "-" + pad(m + 1);
  }

  function showError(text) { errorBox.textContent = text; errorBox.hidden = !text; }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* ── calendar ── */
  function renderCalendar() {
    var y = +state.month.slice(0, 4), m = +state.month.slice(5);
    monthLabel.textContent = MONTHS[m - 1] + " " + y;
    prev.disabled = !state.today || state.month <= state.today.slice(0, 7);
    next.disabled = !state.lastDate || state.month >= state.lastDate.slice(0, 7);
    grid.textContent = "";
    var first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Monday first
    var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (var i = 0; i < first; i++) grid.appendChild(el("span", "bd-day bd-day--blank"));
    for (var d = 1; d <= last; d++) {
      var date = state.month + "-" + pad(d);
      var free = state.days[date] && state.days[date].length;
      var b = el("button", "bd-day" + (free ? " bd-day--free" : "") + (date === state.date ? " is-picked" : "") + (date === state.today ? " bd-day--today" : ""), String(d));
      b.type = "button";
      b.disabled = !free;
      b.setAttribute("data-date", date);
      b.setAttribute("aria-label", niceDate(date) + (free ? ", " + state.days[date].length + " free times" : ", no free times"));
      if (date === state.date) b.setAttribute("aria-pressed", "true");
      grid.appendChild(b);
    }
  }

  function renderTimes() {
    timesBox.textContent = "";
    var times = state.date ? (state.days[state.date] || []) : [];
    if (!state.date) { timesLabel.textContent = "Pick a date to see the free times."; return; }
    timesLabel.textContent = niceDate(state.date);
    times.forEach(function (t) {
      var b = el("button", "bd-time" + (t === state.time ? " is-picked" : ""), niceTime(t));
      b.type = "button";
      b.setAttribute("data-time", t);
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", t === state.time ? "true" : "false");
      timesBox.appendChild(b);
    });
  }

  function renderSummary() {
    summary.textContent = state.date && state.time
      ? (state.mode === "online" ? "Online demo" : "Demo at your office") + " on " + niceDate(state.date) + " at " + niceTime(state.time) + " IST, " + state.minutes + " minutes."
      : "";
  }

  function load(month) {
    var mine = ++request;
    grid.classList.add("is-loading");
    var url = API + "/api/demo/slots?mode=" + state.mode + (month ? "&month=" + month : "");
    return fetch(url, { headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (mine !== request) return;
        if (!j || !j.ok) throw new Error("bad reply");
        state.month = j.month; state.today = j.today; state.lastDate = j.lastDate; state.days = j.days || {}; state.minutes = j.minutes || 45;
        // Opening on a month with nothing left (its last days): show the next one instead, once.
        if (!month && !state.skipped && !Object.keys(state.days).length && state.month < state.lastDate.slice(0, 7)) {
          state.skipped = true;
          return load(shiftMonth(state.month, 1));
        }
        if (state.date && !(state.days[state.date] || []).length && state.date.slice(0, 7) === state.month) { state.date = ""; state.time = ""; }
        if (state.date && state.time && state.date.slice(0, 7) === state.month && state.days[state.date].indexOf(state.time) < 0) state.time = "";
        grid.classList.remove("is-loading");
        renderCalendar(); renderTimes(); renderSummary();
      })
      .catch(function () {
        if (mine !== request) return;
        grid.classList.remove("is-loading");
        showError("We could not load the free times just now. Please try again in a moment, or WhatsApp us on +91 81305 88175.");
      });
  }

  prev.addEventListener("click", function () { showError(""); load(shiftMonth(state.month, -1)); });
  next.addEventListener("click", function () { showError(""); load(shiftMonth(state.month, 1)); });

  grid.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("button[data-date]") : null;
    if (!b || b.disabled) return;
    state.date = b.getAttribute("data-date"); state.time = "";
    showError("");
    renderCalendar(); renderTimes(); renderSummary();
  });

  timesBox.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("button[data-time]") : null;
    if (!b) return;
    state.time = b.getAttribute("data-time");
    showError("");
    renderTimes(); renderSummary();
  });

  Array.prototype.forEach.call(form.querySelectorAll('input[name="mode"]'), function (radio) {
    radio.addEventListener("change", function () {
      if (!radio.checked) return;
      state.mode = radio.value;
      addressRow.hidden = state.mode !== "offline";
      form.elements.address.required = state.mode === "offline";
      showError("");
      load(state.month);
    });
  });

  /* ── submit ── */
  function value(name) { return String(form.elements[name].value || "").trim(); }
  function fail(text, name) {
    showError(text);
    if (name && form.elements[name] && form.elements[name].focus) form.elements[name].focus();
    else errorBox.scrollIntoView({ block: "center" });
    return false;
  }
  function valid() {
    if (!state.date || !state.time) return fail("Please choose a date and time for the demo.");
    if (value("name").length < 2) return fail("Please enter your name.", "name");
    if (value("phone").replace(/\D/g, "").length < 8) return fail("Please enter a contact number we can reach you on.", "phone");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value("email"))) return fail("Please enter a valid email address.", "email");
    if (value("firm").length < 2) return fail("Please enter your firm\u2019s name.", "firm");
    if (state.mode === "offline" && value("address").length < 10) return fail("Please enter the office address for the demo.", "address");
    return true;
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (state.busy || !valid()) return;
    state.busy = true; submit.disabled = true; submit.textContent = "Booking\u2026"; showError("");
    var body = {
      mode: state.mode, date: state.date, time: state.time,
      name: value("name"), phone: value("phone"), email: value("email"), firm: value("firm"),
      address: state.mode === "offline" ? value("address") : "",
      "bot-field": form.elements["bot-field"].value
    };
    fetch(API + "/api/demo/book", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, j: j || {} }; }); })
      .then(function (res) {
        if (res.j.ok) return finish(res.j);
        if (res.j.taken) { state.time = ""; load(state.month); }
        fail(res.j.error || "Something went wrong. Please try again.", res.j.field === "time" ? "" : res.j.field);
      })
      .catch(function () { fail("We could not reach the server. Please check your connection and try again, or WhatsApp us on +91 81305 88175."); })
      .then(function () { state.busy = false; submit.disabled = false; submit.textContent = "Book my demo"; });
  });

  function finish(j) {
    document.getElementById("bd-done-when").textContent = (j.when || (niceDate(state.date) + ", " + niceTime(state.time) + " IST")) + " \u00b7 " + (j.mode === "offline" ? "at your office" : "online");
    document.getElementById("bd-done-text").textContent = j.invited
      ? "A Google Calendar invitation is on its way to " + (j.email || "your inbox") + (j.mode === "offline" ? "." : ", with the Google Meet link.") + " If you do not see it, check the spam folder."
      : "We have your booking. A calendar invitation will reach " + (j.email || "your inbox") + " shortly.";
    var when = j.when || (niceDate(state.date) + ", " + niceTime(state.time) + " IST");
    var message = "Hi Deepansh, I have booked a Legwork demo for " + when + " (" + (j.mode === "offline" ? "at our office" : "online") + "). I am " + value("name") + " from " + value("firm") + ".";
    document.getElementById("bd-done-wa").href = "https://wa.me/918130588175?text=" + encodeURIComponent(message);
    form.hidden = true; done.hidden = false;
    done.focus();
    done.scrollIntoView({ block: "center" });
    if (typeof window.fbq === "function") window.fbq("track", "Lead", { content_name: "Demo booking", content_category: j.mode });
    if (typeof window.gtag === "function") window.gtag("event", "generate_lead", { method: "book_demo", demo_type: j.mode });
  }

  load("");
})();
