/* Enterprise quotation calculator (internal page, not linked from the site).
   External file only (CSP: script-src 'self'; no inline styles or scripts).
   Quotations and the rate card live in localStorage. The only network call is the
   firm search, which sends what is typed in Firm name to Google Places.

   ===================== RATE CARD DEFAULTS — edit here =====================
   All figures INR unless a key says USD. Every one of them can also be changed
   on the page (Rate card), which overrides these for that browser.
   ========================================================================== */
(function () {
  "use strict";

  var TB = 1024; // GB in a TB

  var SUITES = [
    ["tm", "Trademark Suite seats"],
    ["pat", "Patent Suite seats"],
    ["lit", "IP Litigation Suite seats"],
    ["con", "Contract Suite seats"],
    ["master", "Master seats"]
  ];
  var SUITE_SHORT = { tm: "Trademark", pat: "Patent", lit: "Litigation", con: "Contract", master: "Master" };

  var DEFAULTS = {
    // Annual platform fee per seat, by number of seats of that kind.
    seatBands: [5, 10, 15, 20, null],
    seatRates: {
      tm: [100000, 80000, 65000, 55000, 50000],
      pat: [120000, 96000, 78000, 66000, 60000],
      lit: [60000, 48000, 39000, 33000, 30000],
      con: [50000, 40000, 32500, 27500, 25000],
      master: [250000, 200000, 162500, 137500, 125000]
    },
    seatMode: "band", // "band": the band reached prices every seat; "slab": each band at its own rate

    // One-time rollout: base fee (with 2 in-office training sessions) + data migration per GB.
    rolloutBase: 50000,
    migBands: [50, 200, 500, 800, 2 * TB, 3 * TB, null],
    migRates: [1000, 700, 500, 400, 200, 150, 100],
    migMode: "band",

    // Docketing and users (annual).
    docketingAnnual: 54000,
    docketingPerUser: 0,
    perUser: 0,

    // Server & storage, AWS Mumbai list prices (USD).
    usdInr: 85,
    storageUsdGbMonth: 0.025,   // S3 Standard
    backupCopies: 1,            // extra copies of the data kept as backup
    serverBands: [10, 25, 50, null],
    serverUsdMonth: [70, 135, 295, 590], // t3.large, t3.xlarge, m6i.2xlarge, m6i.4xlarge (on demand)
    infraUsdMonth: 25,          // disk, snapshots, data transfer
    awsMarkupPct: 0,

    // AI usage estimate.
    aiUsdPerDraft: 0.7,         // AI cost of one draft, US$
    aiBufferPct: 0,

    gstPct: 18
  };

  var SELLER = {
    name: "LEGWORK AI LABS PVT. LTD.",
    lines: ["C – 4, L.G.F., Jangpura Extension,", "New Delhi – 110014"],
    gstin: "07AAHCL0361R1Z3",
    cin: "U62099DL2026PTC469477",
    contact: "Deepansh Bhati",
    email: "deepansh@thelegwork.ai",
    phone: "+91 81305 88175"
  };

  var LS_RATES = "lw-ent-rates-v3", LS_DRAFT = "lw-ent-draft-v1", LS_SAVED = "lw-ent-saved-v1";

  /* ============================ helpers ============================ */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function num(v) { var n = parseFloat(v); return isFinite(n) && n > 0 ? n : 0; }
  function group(n) {
    var s = String(Math.round(n)), last3 = s.slice(-3), rest = s.slice(0, -3);
    return (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," : "") + last3;
  }
  function inr(n) { return "₹" + group(n); }
  function qty(n) { return (Math.round(n * 100) / 100).toLocaleString("en-IN"); }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function fmtDate(s) {
    if (!s) return "";
    var d = new Date(s + "T00:00:00");
    return isNaN(d) ? "" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).replace("Sept", "Sep");
  }
  function words(n) {
    var ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    var tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    function b100(x) { return x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? "-" + ones[x % 10] : ""); }
    function b1000(x) { return [Math.floor(x / 100) ? ones[Math.floor(x / 100)] + " Hundred" : "", x % 100 ? b100(x % 100) : ""].filter(Boolean).join(" "); }
    var w = Math.round(Math.abs(n)), parts = [];
    var cr = Math.floor(w / 1e7), lk = Math.floor((w % 1e7) / 1e5), th = Math.floor((w % 1e5) / 1000), rest = w % 1000;
    if (cr) parts.push(b1000(cr) + " Crore");
    if (lk) parts.push(b100(lk) + " Lakh");
    if (th) parts.push(b100(th) + " Thousand");
    if (rest) parts.push(b1000(rest));
    return "Rupees " + (parts.join(" ") || "Zero") + " Only";
  }
  function getP(o, p) { return p.split(".").reduce(function (a, k) { return a[k]; }, o); }
  function setP(o, p, v) { var ks = p.split("."), last = ks.pop(); ks.reduce(function (a, k) { return a[k]; }, o)[last] = v; }
  function merge(base, over) {
    if (over == null || typeof base !== "object" || base === null) return over == null ? base : (typeof over === typeof base ? over : base);
    if (Array.isArray(base)) return Array.isArray(over) && over.length === base.length ? base.map(function (b, i) { return merge(b, over[i]); }) : base;
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = merge(base[k], over ? over[k] : undefined); });
    return out;
  }
  function read(key, fallback) { try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; } }
  function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* private mode */ } }

  /* Price a quantity against bands. slab: each band at its own rate.
     band: the band the quantity falls in prices all of it. */
  function tiered(q, bands, rates, mode, unit) {
    var parts = [], total = 0, prev = 0, i;
    if (q <= 0) return { total: 0, working: "" };
    if (mode === "band") {
      for (i = 0; i < bands.length; i++) if (bands[i] === null || q <= bands[i]) break;
      total = q * rates[i];
      return { total: total, working: qty(q) + unit + " × " + inr(rates[i]) };
    }
    for (i = 0; i < bands.length && q > prev; i++) {
      var top = bands[i] === null ? Infinity : bands[i];
      var n = Math.min(q, top) - prev;
      if (n > 0) { total += n * rates[i]; parts.push(qty(n) + unit + " × " + inr(rates[i])); }
      prev = top;
    }
    return { total: total, working: parts.join(" + ") };
  }
  function bandLabel(bands, i, fmt) {
    var from = i === 0 ? 1 : bands[i - 1] + 1;
    return bands[i] === null ? fmt(from) + " +" : fmt(from) + " – " + fmt(bands[i]);
  }
  function gbLabel(g) { return g >= TB && g % TB === 0 ? g / TB + " TB" : g + " GB"; }

  /* ============================ state ============================ */
  var R = merge(DEFAULTS, read(LS_RATES, null));
  if (R.usdInr === 90 && !read("lw-ent-usd85", 0)) { R.usdInr = 85; write(LS_RATES, R); } // the old default, once
  write("lw-ent-usd85", 1);
  function blank() {
    var today = new Date(), until = new Date(); until.setDate(until.getDate() + 15);
    var saved = read(LS_SAVED, []);
    return {
      number: "LW/ENT/" + today.getFullYear() + "/" + ("00" + (saved.length + 1)).slice(-3),
      date: iso(today), validUntil: iso(until),
      firmName: "", firmAddress: "", firmCity: "", firmGstin: "",
      contactName: "", contactRole: "", contactEmail: "", contactPhone: "",
      tmSeats: "", patSeats: "", litSeats: "", conSeats: "", masterSeats: "",
      discount: "", users: "", drafts: "", dataVolume: "", dataUnit: "GB",
      docketing: "no", docketingUsers: "",
      showAws: true, showAi: true, showWorking: true, note: ""
    };
  }
  var F = merge(blank(), read(LS_DRAFT, null));

  /* ============================ the sums ============================ */
  function compute() {
    var o = { seats: [], platform: 0, totalSeats: 0 };
    SUITES.forEach(function (s) {
      var n = Math.floor(num(F[s[0] + "Seats"]));
      if (!n) return;
      var t = tiered(n, R.seatBands, R.seatRates[s[0]], R.seatMode, "");
      o.seats.push({ key: s[0], name: s[1], n: n, working: t.working, amount: t.total });
      o.platform += t.total; o.totalSeats += n;
    });
    o.discountPct = Math.min(100, num(F.discount));
    o.discount = o.platform * o.discountPct / 100;
    o.users = Math.floor(num(F.users));
    o.userFee = o.users * R.perUser;
    o.docketing = F.docketing === "yes";
    o.docketingUsers = o.docketing ? Math.floor(num(F.docketingUsers)) : 0;
    o.docketingFee = o.docketing ? R.docketingAnnual + o.docketingUsers * R.docketingPerUser : 0;
    o.annual = o.platform - o.discount + o.userFee + o.docketingFee;

    o.gb = num(F.dataVolume) * (F.dataUnit === "TB" ? TB : 1);
    o.mig = tiered(o.gb, R.migBands, R.migRates, R.migMode, " GB");
    o.oneTime = R.rolloutBase + o.mig.total;

    var tier = 0, sizeBy = Math.max(o.users, o.docketingUsers, o.totalSeats);
    while (tier < R.serverBands.length - 1 && sizeBy > R.serverBands[tier]) tier++;
    o.storedGb = o.gb * (1 + R.backupCopies);
    var k = R.usdInr * (1 + R.awsMarkupPct / 100) * 12;
    o.aws = {
      sizeBy: sizeBy,
      storage: o.storedGb * R.storageUsdGbMonth * k,
      server: R.serverUsdMonth[tier] * k,
      infra: R.infraUsdMonth * k
    };
    o.aws.total = F.showAws ? o.aws.storage + o.aws.server + o.aws.infra : 0;

    o.drafts = Math.floor(num(F.drafts));
    o.ai = { perDraft: R.aiUsdPerDraft * R.usdInr * (1 + R.aiBufferPct / 100) };
    o.ai.month = o.drafts * o.ai.perDraft;
    o.ai.total = F.showAi ? o.ai.month * 12 : 0;

    o.recurring = o.annual + o.aws.total + o.ai.total;
    o.gstRate = R.gstPct / 100;
    o.year1 = (o.oneTime + o.recurring) * (1 + o.gstRate);
    o.year2 = o.recurring * (1 + o.gstRate);
    return o;
  }

  /* ============================ quotation ============================ */
  function row(desc, sub, amount, cls) {
    return '<tr' + (cls ? ' class="' + cls + '"' : "") + '><td>' + desc + (sub ? '<span class="q-sub">' + sub + "</span>" : "") +
      '</td><td class="q-num">' + amount + "</td></tr>";
  }
  function table(title, aside, rows, totalLabel, total, yearLabel, year) {
    return '<div class="q-sec"><h2>' + title + "</h2><small>" + aside + '</small></div><table class="q-t"><tbody>' + rows +
      '</tbody><tfoot><tr><td>' + totalLabel + '</td><td class="q-num">' + inr(total) + "</td></tr>" + (yearLabel ? '<tr class="q-year"><td>' + yearLabel + '</td><td class="q-num">' + inr(year) + "</td></tr>" : "") + "</tfoot></table>";
  }

  function render() {
    var o = compute(), w = F.showWorking, h = "";
    $("#volOut").textContent = o.gb
      ? "= " + qty(o.gb) + " GB" + (o.gb >= TB ? " (" + qty(o.gb / TB) + " TB)" : "") + " · 1 TB = 1,024 GB"
      : "1 TB = 1,024 GB";
    $('[data-f="docketingUsers"]').disabled = F.docketing !== "yes";

    h += '<header class="q-head"><div><img src="/assets/logo-blue.svg" alt="Legwork" width="170" height="27">' +
      '<div class="q-tag">The AI Associate for Intellectual Property Law</div></div>' +
      '<div class="q-title"><h1>QUOTATION</h1><div class="q-copy">Enterprise plan</div>' +
      "<div>Quotation No.&nbsp; <b>" + esc(F.number) + "</b></div><div>Date&nbsp; <b>" + fmtDate(F.date) + "</b></div>" +
      "<div>Valid until&nbsp; <b>" + fmtDate(F.validUntil) + "</b></div></div></header>";

    var scope = o.seats.map(function (s) { return s.n + " " + SUITE_SHORT[s.key] + (s.n === 1 ? " seat" : " seats"); });
    if (o.users) scope.push(o.users + (o.users === 1 ? " user" : " users"));
    if (o.drafts) scope.push("About " + group(o.drafts) + " drafts a month");
    if (o.gb) scope.push(qty(o.gb) + " GB of data");
    scope.push(o.docketing ? "Docketing" + (o.docketingUsers ? " · " + o.docketingUsers + " users" : "") : "No Docketing");

    h += '<section class="q-parties"><div><div class="q-h">From</div><div class="q-name">' + SELLER.name + "</div>" +
      SELLER.lines.map(function (l) { return "<div>" + esc(l) + "</div>"; }).join("") +
      '<div class="q-gap">GSTIN: ' + SELLER.gstin + "</div><div>CIN: " + SELLER.cin + "</div>" +
      '<div class="q-gap">' + SELLER.contact + "</div><div>" + SELLER.email + " · " + SELLER.phone + "</div></div>" +
      '<div><div class="q-h">Prepared for</div><div class="q-name">' + (esc(F.firmName) || "&nbsp;") + "</div>" +
      esc(F.firmAddress).split(/\n/).filter(Boolean).map(function (l) { return "<div>" + l + "</div>"; }).join("") +
      (F.firmCity ? "<div>" + esc(F.firmCity) + "</div>" : "") +
      (F.firmGstin ? '<div class="q-gap">GSTIN: ' + esc(F.firmGstin) + "</div>" : "") +
      (F.contactName ? '<div class="q-gap"><b>' + esc(F.contactName) + "</b>" + (F.contactRole ? ", " + esc(F.contactRole) : "") + "</div>" : "") +
      ([F.contactEmail, F.contactPhone].filter(Boolean).length ? "<div>" + [F.contactEmail, F.contactPhone].filter(Boolean).map(esc).join(" · ") + "</div>" : "") +
      '</div><div><div class="q-h">Requirement</div><div class="q-chips">' +
      scope.map(function (c) { return "<span>" + esc(c) + "</span>"; }).join("") + "</div></div></section>";

    // A. annual platform fee
    var rows = o.seats.map(function (s) { return row(esc(s.name) + " · " + s.n, w ? s.working + " a year" : "", inr(s.amount)); }).join("");
    if (!o.seats.length) rows = row("No seats entered", "", inr(0));
    if (o.discount) rows += row("Discount on the platform fee · " + qty(o.discountPct) + "%", "", "− " + inr(o.discount), "q-less");
    if (o.userFee) rows += row("Users · " + o.users, w ? o.users + " × " + inr(R.perUser) + " a year" : "", inr(o.userFee));
    if (o.docketing) rows += row("Legwork IP Docketing for the firm" + (o.docketingUsers ? " · " + o.docketingUsers + " users" : ""),
      w && R.docketingPerUser && o.docketingUsers ? inr(R.docketingAnnual) + " + " + o.docketingUsers + " × " + inr(R.docketingPerUser) + " a year" : "", inr(o.docketingFee));
    h += table("A · Annual platform fee", "Per year, billed annually in advance", rows, "Annual platform fee", o.annual);

    // B. one-time rollout
    rows = row("Rollout fee", "Set-up of the firm's workspace, with 2 in-office training sessions", inr(R.rolloutBase));
    rows += row("Data migration · " + qty(o.gb) + " GB", w ? o.mig.working : "", inr(o.mig.total));
    h += table("B · Rollout and data migration", "One-time", rows, "One-time rollout", o.oneTime);

    // C. server & storage
    if (F.showAws) {
      rows = row("Storage · " + qty(o.storedGb) + " GB", qty(o.gb) + " GB of data" + (R.backupCopies ? " with " + R.backupCopies + " backup " + (R.backupCopies === 1 ? "copy" : "copies") : ""), inr(o.aws.storage));
      rows += row("Application server", "Sized for " + (o.aws.sizeBy || 0) + " users, running all year", inr(o.aws.server));
      rows += row("Disk, snapshots and data transfer", "", inr(o.aws.infra));
      h += table("C · Server and storage", "Estimate for a year · AWS Mumbai pricing · billed at actuals", rows, "Estimated server and storage", o.aws.total);
    }

    // D. AI
    if (F.showAi) {
      rows = row("AI drafting · about " + group(o.drafts) + " drafts a month",
        w ? group(o.drafts) + " drafts × ₹" + o.ai.perDraft.toFixed(2) + " a draft × 12 months" : "About " + group(o.drafts * 12) + " drafts a year", inr(o.ai.total));
      h += table((F.showAws ? "D" : "C") + " · AI usage", "Estimate for a year · billed at actuals", rows, "Estimated AI usage", o.ai.total);
    }

    // final calculation: annual and monthly side by side
    var withGst = 1 + o.gstRate;
    var two = function (desc, sub, year, cls) {
      return "<tr" + (cls ? ' class="' + cls + '"' : "") + "><td>" + desc + (sub ? '<span class="q-sub">' + sub + "</span>" : "") +
        '</td><td class="q-num">' + inr(year) + '</td><td class="q-num">' + inr(year / 12) + "</td></tr>";
    };
    var one = function (desc, sub, amount, cls) {
      return "<tr" + (cls ? ' class="' + cls + '"' : "") + "><td>" + desc + (sub ? '<span class="q-sub">' + sub + "</span>" : "") +
        '</td><td class="q-num" colspan="2">' + inr(amount) + "</td></tr>";
    };
    h += '<div class="q-sec"><h2>Final calculation</h2><small>The platform fee is billed annually; the monthly column is the year divided by twelve</small></div>' +
      '<section class="q-sum"><table><thead><tr><th></th><th class="q-num">Annual</th><th class="q-num">Monthly</th></tr></thead><tbody>' +
      two("Platform fee", "Billed annually in advance", o.annual) +
      (F.showAws ? two("Server and storage, estimated", "", o.aws.total) : "") +
      (F.showAi ? two("AI usage, estimated", "", o.ai.total) : "") +
      two("Subtotal", "", o.recurring, "q-strong") +
      two("GST at " + qty(R.gstPct) + "%", "", o.recurring * o.gstRate) +
      two("Total, including GST", words(o.year2) + " a year", o.year2, "q-grand") +
      one("One-time rollout and data migration", "Including GST of " + inr(o.oneTime * o.gstRate), o.oneTime * withGst) +
      two("First year in all", "The annual total and the one-time rollout, including GST; monthly is that spread over twelve months", o.year1, "q-strong") +
      "</tbody></table></section>";

    var terms = [
      ["Platform fee", "Billed annually, payable in advance. Covers the seats listed above for twelve months from go-live. The monthly figure is the annual fee divided by twelve."],
      ["Rollout", "One-time, payable before go-live. Includes the firm's set-up, migration of the data volume stated above, and 2 in-office training sessions."]
    ];
    if (F.showAws || F.showAi) terms.push(["Estimates", (F.showAws && F.showAi ? "Server, storage and AI usage are" : F.showAws ? "Server and storage are" : "AI usage is") + " estimated for this requirement and billed at actuals; the amount billed will follow real use."]);
    terms.push(["GST", qty(R.gstPct) + "%: IGST for a place of supply outside Delhi; CGST and SGST in equal halves within Delhi."]);
    terms.push(["Payment", "Within 2 business days of the tax invoice, by bank transfer."]);
    terms.push(["Your data", "The firm's records and documents remain its own, with a full export on request."]);
    terms.push(["Validity", "This quotation is valid until " + fmtDate(F.validUntil) + "."]);
    if (F.note) terms.push(["Note", esc(F.note)]);
    h += '<div class="q-sec"><h2>Commercial terms</h2><small></small></div><table class="q-terms"><tbody>' +
      terms.map(function (t) { return "<tr><td>" + t[0] + "</td><td>" + t[1] + "</td></tr>"; }).join("") + "</tbody></table>";

    h += '<section class="q-sign"><div><div class="q-h">For Legwork AI Labs Pvt. Ltd.</div><div class="q-line"></div><div>' + SELLER.contact + "</div></div>" +
      '<div><div class="q-h">Accepted for ' + (esc(F.firmName) || "the firm") + '</div><div class="q-line"></div><div>Name, signature and date</div></div></section>' +
      '<footer class="q-foot"><span>www.thelegwork.ai</span><span>Quotation ' + esc(F.number) + "</span></footer>";

    $("#quote").innerHTML = h;
  }

  /* ============================ rate card ============================ */
  function rin(path, step) { return '<input type="number" min="0" step="' + (step || "any") + '" data-r="' + path + '" value="' + getP(R, path) + '">'; }
  function field(label, path, step) { return "<label>" + label + rin(path, step) + "</label>"; }
  function modeSel(path) {
    var v = getP(R, path);
    return '<label class="wide">How the bands apply<select data-r="' + path + '">' +
      '<option value="slab"' + (v === "slab" ? " selected" : "") + ">Slab-wise: each band at its own rate</option>" +
      '<option value="band"' + (v === "band" ? " selected" : "") + ">Band reached sets the rate for the whole quantity</option></select></label>";
  }
  function renderRates() {
    var h = "<h3>Annual platform fee per seat</h3><table class=\"rt\"><thead><tr><th>Seats</th>" +
      SUITES.map(function (s) { return "<th>" + SUITE_SHORT[s[0]] + "</th>"; }).join("") + "</tr></thead><tbody>";
    R.seatBands.forEach(function (b, i) {
      h += "<tr><th>" + bandLabel(R.seatBands, i, String) + "</th>" + SUITES.map(function (s) { return "<td>" + rin("seatRates." + s[0] + "." + i, 1000) + "</td>"; }).join("") + "</tr>";
    });
    h += "</tbody></table>" + modeSel("seatMode") +
      '<p class="fine">Bands count the seats of each kind separately. Every kind steps down like Trademark: 100%, 80%, 65%, 55% and 50% of its first rate.</p>';

    h += "<h3>Rollout and data migration (one-time)</h3><div class=\"grid2\">" + field("Rollout fee, with 2 training sessions", "rolloutBase", 1000) + "</div>" +
      "<table class=\"rt rt--two\"><thead><tr><th>Data</th><th>₹ per GB</th></tr></thead><tbody>";
    R.migBands.forEach(function (b, i) {
      var from = i === 0 ? "Up to " + gbLabel(b) : b === null ? "Above " + gbLabel(R.migBands[i - 1]) : gbLabel(R.migBands[i - 1] + (R.migBands[i - 1] >= TB ? 0 : 1)) + " – " + gbLabel(b);
      h += "<tr><th>" + from + "</th><td>" + rin("migRates." + i, 10) + "</td></tr>";
    });
    h += "</tbody></table>" + modeSel("migMode");

    h += "<h3>Docketing and users (a year)</h3><div class=\"grid3\">" + field("Docketing, for the firm", "docketingAnnual", 1000) +
      field("Per Docketing user", "docketingPerUser", 100) + field("Per user", "perUser", 100) + "</div>";

    h += "<h3>Server and storage (AWS Mumbai, USD)</h3><div class=\"grid3\">" + field("₹ per US$", "usdInr") +
      field("Storage, $ per GB a month", "storageUsdGbMonth") + field("Backup copies", "backupCopies", 1) +
      field("Disk, snapshots, transfer, $ a month", "infraUsdMonth") + field("Margin on AWS cost (%)", "awsMarkupPct") + "</div>" +
      "<table class=\"rt rt--two\"><thead><tr><th>Users</th><th>Server, $ a month</th></tr></thead><tbody>";
    R.serverBands.forEach(function (b, i) { h += "<tr><th>" + bandLabel(R.serverBands, i, String) + "</th><td>" + rin("serverUsdMonth." + i) + "</td></tr>"; });
    h += "</tbody></table>";

    h += "<h3>AI usage estimate</h3><div class=\"grid3\">" + field("AI cost per draft, US$", "aiUsdPerDraft") + field("Buffer (%)", "aiBufferPct") + field("GST (%)", "gstPct") + "</div>" +
      '<p class="fine">Drafts a month × cost per draft × ₹ per US$ (set under Server and storage) × 12.</p>';
    $("#rateCard").innerHTML = h;
  }

  /* ============================ form wiring ============================ */
  function fill() {
    $$("[data-f]").forEach(function (el) {
      var v = F[el.getAttribute("data-f")];
      if (el.type === "checkbox") el.checked = !!v; else el.value = v == null ? "" : v;
    });
  }
  function status(msg) { $("#status").textContent = msg; }
  function refreshSaved() {
    var list = read(LS_SAVED, []);
    $("#savedList").innerHTML = '<option value="">Saved quotations (' + list.length + ")…</option>" + list.map(function (q) {
      return '<option value="' + esc(q.id) + '">' + esc(q.form.number + " · " + (q.form.firmName || "No firm name")) + "</option>";
    }).join("");
  }

  document.addEventListener("input", function (e) {
    var el = e.target, f = el.getAttribute && el.getAttribute("data-f"), r = el.getAttribute && el.getAttribute("data-r");
    if (f) { F[f] = el.type === "checkbox" ? el.checked : el.value; write(LS_DRAFT, F); render(); }
    else if (r) { setP(R, r, el.tagName === "SELECT" ? el.value : num(el.value)); write(LS_RATES, R); render(); }
  });

  $("#btnResetRates").addEventListener("click", function () {
    if (!confirm("Put every rate back to its default?")) return;
    R = clone(DEFAULTS); try { localStorage.removeItem(LS_RATES); } catch (e) { /* ignore */ }
    renderRates(); render(); status("Rate card reset to defaults.");
  });
  $("#btnSave").addEventListener("click", function () {
    var list = read(LS_SAVED, []), id = F.number || String(Date.now());
    list = list.filter(function (q) { return q.id !== id; });
    list.unshift({ id: id, savedAt: new Date().toISOString(), form: clone(F), rates: clone(R) });
    write(LS_SAVED, list); refreshSaved(); status("Saved " + id + " in this browser.");
  });
  $("#btnLoad").addEventListener("click", function () {
    var id = $("#savedList").value, q = read(LS_SAVED, []).filter(function (x) { return x.id === id; })[0];
    if (!q) return;
    F = merge(blank(), q.form); R = merge(DEFAULTS, q.rates); write(LS_DRAFT, F); write(LS_RATES, R);
    fill(); renderRates(); render(); status("Opened " + id + " with the rates it was saved at.");
  });
  $("#btnDelete").addEventListener("click", function () {
    var id = $("#savedList").value;
    if (!id || !confirm("Delete saved quotation " + id + "?")) return;
    write(LS_SAVED, read(LS_SAVED, []).filter(function (x) { return x.id !== id; })); refreshSaved(); status("Deleted " + id + ".");
  });
  $("#btnNew").addEventListener("click", function () {
    F = blank(); write(LS_DRAFT, F); fill(); render(); status("New quotation started.");
  });
  $("#btnPrint").addEventListener("click", function () {
    var old = document.title;
    document.title = ("Legwork-Enterprise-Quotation-" + F.number + (F.firmName ? "-" + F.firmName : "")).replace(/[\\/:*?"<>|\s]+/g, "-");
    window.print();
    setTimeout(function () { document.title = old; }, 500);
  });

  /* ============================ firm search (Google Places) ============================
     Calls the Places API (New) web service directly; no Google script is loaded.
     The key is typed into the page and kept in this browser, never in this file. */
  var LS_KEY = "lw-ent-gkey", PLACES = "https://places.googleapis.com/v1/";
  var gKey = read(LS_KEY, ""), session = "", timer = 0, seq = 0, picks = [], on = -1;
  var firmIn = $("#firmName"), firmList = $("#firmList");
  function hint(msg) { $("#firmHint").textContent = msg || (gKey ? "" : "Firm search is off until a Google Places API key is saved below."); }
  function token() { return session || (session = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2))); }
  function closeList() { firmList.hidden = true; firmList.innerHTML = ""; picks = []; on = -1; firmIn.setAttribute("aria-expanded", "false"); }
  function places(path, opts) {
    opts.headers = Object.assign({ "X-Goog-Api-Key": gKey }, opts.headers || {});
    return fetch(PLACES + path, opts).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) throw new Error((j.error && j.error.message) || "HTTP " + r.status); return j; });
    });
  }
  function search(text) {
    var mine = ++seq;
    places("places:autocomplete", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: text, sessionToken: token(), regionCode: "in", languageCode: "en" }) })
      .then(function (j) {
        if (mine !== seq) return;
        picks = (j.suggestions || []).map(function (s) { return s.placePrediction; }).filter(Boolean);
        on = -1; hint("");
        firmList.innerHTML = picks.length ? picks.map(function (p, i) {
          var f = p.structuredFormat || {}, main = (f.mainText && f.mainText.text) || (p.text && p.text.text) || "";
          return '<button type="button" class="ac__item" role="option" data-i="' + i + '"><span class="ac__main">' + esc(main) +
            '</span><span class="ac__sub">' + esc((f.secondaryText && f.secondaryText.text) || "") + "</span></button>";
        }).join("") : '<div class="ac__note">No match on Google. Keep typing, or enter the firm by hand.</div>';
        firmList.hidden = false; firmIn.setAttribute("aria-expanded", "true");
      })
      .catch(function (e) { if (mine === seq) { closeList(); hint("Firm search failed: " + e.message); } });
  }
  function pick(i) {
    var p = picks[i]; if (!p) return;
    var tok = token(); session = ""; closeList(); hint("Fetching the address…");
    places("places/" + encodeURIComponent(p.placeId) + "?sessionToken=" + encodeURIComponent(tok) + "&languageCode=en",
      { headers: { "X-Goog-FieldMask": "displayName,formattedAddress,addressComponents" } })
      .then(function (d) {
        var comp = function (t) { var c = (d.addressComponents || []).filter(function (x) { return (x.types || []).indexOf(t) > -1; })[0]; return c ? c.longText : ""; };
        var name = (d.displayName && d.displayName.text) || F.firmName;
        var city = comp("locality") || comp("postal_town") || comp("administrative_area_level_3");
        var state = comp("administrative_area_level_1"), pin = comp("postal_code"), country = comp("country");
        var drop = [name, city, state, pin, country, (state + " " + pin).trim()].filter(Boolean).map(function (s) { return s.toLowerCase(); });
        F.firmName = name;
        F.firmAddress = (d.formattedAddress || "").split(/,\s*/).filter(function (part) { return part && drop.indexOf(part.toLowerCase()) < 0; }).join(", ");
        F.firmCity = [city, [state, pin].filter(Boolean).join(" ")].filter(Boolean).join(", ") + (country && country !== "India" ? ", " + country : "");
        write(LS_DRAFT, F); fill(); render(); hint("Address filled from Google. Check it before sending.");
      })
      .catch(function (e) { hint("Could not fetch the address: " + e.message); });
  }
  firmIn.addEventListener("input", function () {
    clearTimeout(timer); seq++;
    var text = firmIn.value.trim();
    if (!gKey || text.length < 3) { closeList(); return; }
    timer = setTimeout(function () { search(text); }, 300);
  });
  firmIn.addEventListener("keydown", function (e) {
    if (firmList.hidden || !picks.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      on = (on + (e.key === "ArrowDown" ? 1 : -1) + picks.length) % picks.length;
      $$(".ac__item", firmList).forEach(function (b, i) { b.classList.toggle("is-on", i === on); });
    } else if (e.key === "Enter" && on > -1) { e.preventDefault(); pick(on); }
    else if (e.key === "Escape") closeList();
  });
  firmList.addEventListener("mousedown", function (e) { e.preventDefault(); }); // keep focus so the click lands
  firmList.addEventListener("click", function (e) {
    var b = e.target.closest(".ac__item"); if (b) pick(+b.getAttribute("data-i"));
  });
  firmIn.addEventListener("blur", function () { setTimeout(closeList, 150); });
  $("#btnKey").addEventListener("click", function () {
    gKey = $("#gKey").value.trim(); write(LS_KEY, gKey); $("#gKey").value = "";
    $("#keyBox").open = false; hint(gKey ? "Key saved in this browser. Type a firm name to search." : "");
  });
  hint(""); if (!gKey) $("#keyBox").open = true;

  fill(); renderRates(); refreshSaved(); render();
})();
