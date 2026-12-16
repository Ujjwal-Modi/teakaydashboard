// Sales Team Report dashboard — plain JavaScript, no libraries.
// Data comes from /api/sheets (Daily Log rows grouped by date, plus the Staff tab with teams).

// ---------- Settings ----------
var DATA_URL = "/api/sheets";
var REFRESH_MINUTES = 5;

// Red flag rules. Change the numbers here if your targets change.
var RULES = {
  loginAfter: "10:00",      // log-in later than this
  logoutBefore: "18:00",    // log-out earlier than this
  firstActAfter: "11:00",   // first activity later than this
  lastActBefore: "17:30",   // last activity earlier than this
  minTC: 30,                // Retailing: TC below this
  minPC: 20,                // Retailing: PC below this
  minCBox: 100,             // Retailing: C Box below this
  minCount: 5               // Search + Visit together: below this (on days with either above 0)
};

var DAY_START = 6 * 60;   // timeline starts at 6:00
var DAY_END = 24 * 60;    // timeline ends at midnight

var COLUMNS = [
  ["Sales Person Name", "name"], ["Type", "type"], ["Plan Follow", "plan"],
  ["TC", "tc"], ["PC", "pc"], ["C Box", "cbox"],
  ["Log-in Time", "login"], ["Log-Out Time", "logout"],
  ["First Act time", "first"], ["Last Act Time", "last"],
  ["No. of Search", "search"], ["No. of visit", "visit"],
  ["Photo Check", "photo"], ["Name Check", "nameCheck"],
  ["off Beats", "offBeat"], ["Less Beats", "lessBeat"],
  ["Fake TC", "fakeTc"], ["Fake PC", "fakePc"], ["Fake No", "fakeNo"],
  ["Distributor stock not taken?", "stockMissed"],
  ["Remarks", "remarks"]
];
// How each rule is named when flags are counted over several days
var FLAG_GROUP = {
  login: "Late or missing log-in", logout: "Early or missing log-out", outBeforeIn: "Log-out before log-in",
  first: "Late first activity", last: "Early last activity",
  tc: "TC below target", pc: "PC below target", cbox: "C Box below target",
  searchVisit: "Search + visit below target", plan: "Beat plan not followed",
  photo: "Photo wrong or missing", nameCheck: "Shop name wrong",
  offBeat: "Outside beat", lessBeat: "Beat not fully covered",
  fakeTc: "Fake TC", fakePc: "Fake PC", fakeNo: "Fake number",
  stockMissed: "Distributor stock not taken"
};
var MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

var LABEL = {};
var HEADER_TO_KEY = {};
COLUMNS.forEach(function (c) { LABEL[c[1]] = c[0]; HEADER_TO_KEY[norm(c[0])] = c[1]; });
// The 7 check columns are now yes/no questions (Yes = problem). Old and new headers both work.
var CHECKS = [
  ["photo", "Photo wrong or missing?"], ["nameCheck", "Shop name wrong?"],
  ["offBeat", "Travelled outside his beat?"], ["lessBeat", "Beat not fully covered?"],
  ["fakeTc", "Fake calls (TC) reported?"], ["fakePc", "Fake orders (PC) reported?"], ["fakeNo", "Fake phone number given?"],
  ["stockMissed", "Distributor stock not taken?"]
];
// What a card says when the answer is Yes
var CHECK_YES = {
  photo: "Photo is wrong or missing", nameCheck: "Shop name is wrong",
  offBeat: "Travelled outside his beat", lessBeat: "Beat was not fully covered",
  fakeTc: "Fake calls (TC) reported", fakePc: "Fake orders (PC) reported", fakeNo: "Fake phone number given",
  stockMissed: "Distributor stock was not taken"
};
var NUMBER_FLAGS = { tc: 1, pc: 1, cbox: 1, searchVisit: 1, login: 1, logout: 1 };
function isYes(v) { return /^(yes|y)$/.test(norm(v)); }
// One day: a line for each question answered Yes
function yesList(r, plain) {
  var items = CHECKS.filter(function (c) { return isYes(r[c[0]]); }).map(function (c) {
    return "<li>" + esc(CHECK_YES[c[0]]) + "</li>";
  });
  return items.length ? '<ul class="dw-card__yes' + (plain ? " dw-card__yes--plain" : "") + '">' + items.join("") + "</ul>" : "";
}
// Several days: a line for each question answered Yes at least once, with the number of days
function yesListRange(recs) {
  var items = [];
  CHECKS.forEach(function (c) {
    var n = recs.filter(function (r) { return isYes(r[c[0]]); }).length;
    if (n) items.push("<li>" + esc(CHECK_YES[c[0]]) + ' <span class="dw-card__yesn">' + n + " day" + (n > 1 ? "s" : "") + "</span></li>");
  });
  return items.length ? '<ul class="dw-card__yes">' + items.join("") + "</ul>" : "";
}
CHECKS.forEach(function (c) { HEADER_TO_KEY[norm(c[1])] = c[0]; HEADER_TO_KEY[norm(c[1].replace(/\?$/, ""))] = c[0]; });

// ---------- State ----------
var state = {
  days: [],              // one entry per date that has rows: { iso, header, rows, version }
  teamOf: {},            // person key -> team name (from the Staff tab)
  inactive: {},          // person key -> true when Status is Inactive in the Staff tab (hidden everywhere)
  range: null,           // { from: "2026-11-01", to: "2026-11-13" }
  mode: "avg",           // "avg" or "total"
  team: "all",
  view: "home",           // "home" (charts) or "people" (sales person cards)
  sort: "name",
  open: {},
  person: null,          // person key when a person's own page is open (from the link: #person=NAME)
  personFilter: "all",   // one sales person (key), or "all"
  typeFilter: "all",
  onlyFlagged: false,
  flagFilter: "all",     // one red flag rule (key from FLAG_GROUP), or "all"
  loading: false,
  error: "",
  cal: { open: false, month: null, pending: null }
};

// ---------- Helpers ----------
function norm(s) { return String(s == null ? "" : s).trim().toLowerCase().replace(/\s+/g, " "); }
function num(v) { var n = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return isFinite(n) ? n : 0; }
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function titleCase(s) { return String(s).toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
function pct(a, b) { return b > 0 ? Math.round((a / b) * 100) : null; }
function round1(n) { return Math.round(n * 10) / 10; }
function round2(n) { return Math.round(n * 100) / 100; }
// Keep only first and last name: "BIPIN KUMAR PANDAY" -> "BIPIN PANDAY"
function shortName(name) {
  var w = String(name || "").trim().split(/\s+/).filter(Boolean);
  return w.length > 2 ? w[0] + " " + w[w.length - 1] : w.join(" ");
}
function displayName(name) { return titleCase(shortName(name)); }
function personKey(name) { return shortName(name).toUpperCase(); }
function toMinutes(v) {
  var m = String(v == null ? "" : v).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/);
  if (!m) return null;
  var h = +m[1];
  var ap = m[3] ? m[3].toLowerCase() : "";
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  return h * 60 + +m[2];
}
function fmtClock(min) {
  if (min == null) return "—";
  min = Math.round(min);
  var h = Math.floor(min / 60) % 24;
  var m = String(min % 60);
  if (m.length < 2) m = "0" + m;
  return h + ":" + m; // 24-hour, as in the sheet
}
function fmtDur(min) {
  if (min == null || min < 0) return "—";
  min = Math.round(min);
  var m = String(min % 60);
  if (m.length < 2) m = "0" + m;
  return Math.floor(min / 60) + "h " + m + "m";
}
function yesNo(v) {
  var s = norm(v);
  if (/^y(es)?$/.test(s)) return "yes";
  if (/^no?$/.test(s)) return "no";
  return "unknown";
}
function isOff(type) { return /absent|leave|holiday/i.test(type || ""); }
function hashText(s) {
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// ---------- Dates ----------
function pad2(n) { return (n < 10 ? "0" : "") + n; }
function isoOf(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
function dateOf(iso) { var p = iso.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
function addDays(iso, n) { var d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); }
function daysBetween(a, b) { return Math.round((dateOf(b) - dateOf(a)) / 864e5); }
function todayIso() { return isoOf(new Date()); }
function monthStart(iso) { return iso.slice(0, 8) + "01"; }
function monthEnd(iso) { var d = dateOf(monthStart(iso)); d.setMonth(d.getMonth() + 1); d.setDate(0); return isoOf(d); }
function shortDate(iso) { var d = dateOf(iso); return d.getDate() + " " + MONTH_SHORT[d.getMonth()]; }
function rangeLabel(r) {
  if (!r) return "Choose dates";
  var a = dateOf(r.from), b = dateOf(r.to);
  if (r.from === r.to) return WEEKDAYS[a.getDay()] + ", " + a.getDate() + " " + MONTH_SHORT[a.getMonth()] + " " + a.getFullYear();
  if (r.from === monthStart(r.from) && (r.to === monthEnd(r.from))) return MONTH_LONG[a.getMonth()] + " " + a.getFullYear();
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth())
    return a.getDate() + " – " + b.getDate() + " " + MONTH_SHORT[a.getMonth()] + " " + a.getFullYear();
  if (a.getFullYear() === b.getFullYear())
    return a.getDate() + " " + MONTH_SHORT[a.getMonth()] + " – " + b.getDate() + " " + MONTH_SHORT[b.getMonth()] + " " + b.getFullYear();
  return a.getDate() + " " + MONTH_SHORT[a.getMonth()] + " " + a.getFullYear() + " – " + b.getDate() + " " + MONTH_SHORT[b.getMonth()] + " " + b.getFullYear();
}
function isSingleDay() { return state.range && state.range.from === state.range.to; }

// ---------- Red flag rules ----------
function ruleFlags(r) {
  var flags = [];
  r.bad = {};
  if (r.off) return flags;
  function add(key, text) { flags.push({ key: key, text: text }); r.bad[key] = true; }

  // a blank log-in or log-out is not a flag
  if (r.loginM == null) { if (String(r.login || "").trim()) add("login", "Log-in not a time: " + r.login); }
  else if (r.loginM > toMinutes(RULES.loginAfter)) add("login", "Logged in " + fmtClock(r.loginM));
  if (r.logoutM == null) { if (String(r.logout || "").trim()) add("logout", "Log-out not a time: " + r.logout); }
  else if (r.loginM != null && r.logoutM < r.loginM) {
    // log-out earlier than log-in: shown as entered and flagged, so the sheet can be checked
    add("outBeforeIn", "Log-out " + fmtClock(r.logoutM) + " is before log-in " + fmtClock(r.loginM));
    r.bad.logout = true;
  }
  else if (r.logoutM < toMinutes(RULES.logoutBefore)) add("logout", "Logged out " + fmtClock(r.logoutM));
  if (r.planYN === "no") add("plan", "Beat plan not followed");
  if (r.firstM != null && r.firstM > toMinutes(RULES.firstActAfter)) add("first", "First activity " + fmtClock(r.firstM));
  if (r.lastM != null && r.lastM < toMinutes(RULES.lastActBefore)) add("last", "Last activity " + fmtClock(r.lastM));

  // targets go by the numbers, not the Type column: TC above 0 makes it a retailing day,
  // a Search or Visit number above 0 makes it a search or visit day
  if (r.isRetail) {
    if (r.tcN < RULES.minTC) add("tc", "TC " + r.tcN + " (target " + RULES.minTC + ")");
    if (r.pcN < RULES.minPC) add("pc", "PC " + r.pcN + " (target " + RULES.minPC + ")");
    if (r.cboxN < RULES.minCBox) add("cbox", "C Box " + round2(r.cboxN) + " (target " + RULES.minCBox + ")");
  }
  // one rule for search and visit together: on a day with either above 0, search + visit must be at least the target
  if (r.isSearch || r.isVisit) {
    var sv = num(r.search) + num(r.visit);
    if (sv < RULES.minCount) {
      add("searchVisit", "Search + visit " + sv + " (" + num(r.search) + " + " + num(r.visit) + ", target " + RULES.minCount + ")");
      r.bad.search = r.bad.visit = true; // show both figures in red
    }
  }

  // Yes (or any other answer, as in older rows: "Not OK", "No photo", a number, a note) raises a flag;
  // blank, No, OK and 0 don't.
  CHECKS.forEach(function (c) {
    var k = c[0], s = norm(r[k]);
    if (!s || /^(no|ok|okay|0|nil|none|-)$/.test(s)) return;
    add(k, /^(yes|y)$/.test(s) ? FLAG_GROUP[k] : FLAG_GROUP[k] + ": " + r[k]);
  });
  return flags;
}

function allFlags(r) {
  return r.flags;
}

// ---------- Parse one day ----------
function parseDay(iso, values) {
  values = values || [];
  var header = values[0] || [];
  var body = values.slice(1);
  var idx = {};
  header.forEach(function (h, i) {
    var k = HEADER_TO_KEY[norm(h)];
    if (k && idx[k] == null) idx[k] = i;
  });
  var nameCol = idx.name != null ? idx.name : 1;
  var rows = body
    .filter(function (r) { return r && String(r[nameCol] || "").trim(); })
    .map(function (raw) {
      var rec = { _raw: raw, iso: iso };
      COLUMNS.forEach(function (c) {
        var v = idx[c[1]] != null ? raw[idx[c[1]]] : "";
        rec[c[1]] = v == null ? "" : String(v).trim();
      });
      var login = toMinutes(rec.login);
      var logout = toMinutes(rec.logout);
      rec.key = personKey(rec.name);
      rec.off = isOff(rec.type);
      // what kind of work the day was (averages are taken over the matching days)
      var t = norm(rec.type);
      // search and visit days are counted from the numbers, not the type: any day with more than 0 counts
      rec.isSearch = !rec.off && num(rec.search) > 0;
      rec.isVisit = !rec.off && num(rec.visit) > 0;
      rec.planYN = yesNo(rec.plan);
      rec.tcN = num(rec.tc);
      rec.pcN = num(rec.pc);
      rec.cboxN = num(rec.cbox);
      // a retail day is any working day with TC above 0, whatever the type says (TC, PC and C Box are averaged over these)
      rec.isRetail = !rec.off && rec.tcN > 0;
      rec.prod = pct(rec.pcN, rec.tcN);
      rec.loginM = login;
      rec.logoutM = logout;
      rec.firstM = toMinutes(rec.first);
      rec.lastM = toMinutes(rec.last);
      rec.workMin = login != null && logout != null ? logout - login : null;
      rec.activeMin = rec.firstM != null && rec.lastM != null ? rec.lastM - rec.firstM : null;
      rec.flags = ruleFlags(rec);
      return rec;
    });
  return { iso: iso, header: header, rows: rows, version: hashText(JSON.stringify(values)) };
}

// ---------- Selection ----------
function teamName(r) { return state.teamOf[r.key] || "No team"; }
function daysInRange() {
  if (!state.range) return [];
  return state.days.filter(function (d) { return d.iso >= state.range.from && d.iso <= state.range.to; });
}
// Rows in the selected dates and team (search/type filters are applied per view)
function recordsInRange() {
  var out = [];
  daysInRange().forEach(function (d) {
    d.rows.forEach(function (r) { if (!state.inactive[r.key] && (state.team === "all" || teamName(r) === state.team)) out.push(r); });
  });
  return out;
}
function applyFilters(recs) {
  return recs.filter(function (r) {
    return (state.personFilter === "all" || r.key === state.personFilter) &&
      (state.typeFilter === "all" || (state.typeFilter === OFF_TYPE ? isOff(r.type) : r.type === state.typeFilter));
  });
}
function defaultRange() {
  var today = todayIso();
  var from = monthStart(today);
  var hasThisMonth = state.days.some(function (d) { return d.iso >= from && d.iso <= today; });
  if (hasThisMonth || !state.days.length) return { from: from, to: today };
  var last = state.days[state.days.length - 1].iso; // no data this month yet: show the latest month with data
  return { from: monthStart(last), to: last };
}

// ---------- Totals and averages ----------
function avgOf(sum, count) { return count ? sum / count : null; }
function showNum(total, workDays, decimals) {
  if (state.mode === "avg") {
    if (!workDays) return "—";
    var v = total / workDays;
    return String(decimals === 0 ? Math.round(v) : round1(v));
  }
  return String(round2(total));
}
function modeWord() { return state.mode === "avg" ? "avg / day" : "total"; }
function modeWordRetail() { return state.mode === "avg" ? "avg / retail day" : "total"; }

function dayCount(recs) {
  var seen = {};
  recs.forEach(function (r) { seen[r.iso] = true; });
  return Object.keys(seen).length;
}
function smv(p) {
  return [showNum(p.search, p.searchDays), showNum(p.visit, p.visitDays)];
}
function aggregate(recs) {
  var map = {};
  var order = [];
  recs.forEach(function (r) {
    var p = map[r.key];
    if (!p) {
      p = map[r.key] = { key: r.key, name: shortName(r.name), team: teamName(r), recs: [], days: 0, work: 0, off: 0,
        tc: 0, pc: 0, cbox: 0, search: 0, visit: 0, retailDays: 0, searchDays: 0, visitDays: 0, planYes: 0, planKnown: 0, flags: 0, flaggedDays: 0,
        groups: {}, types: {}, t: { login: [0, 0], logout: [0, 0], first: [0, 0], last: [0, 0], active: [0, 0] } };
      order.push(r.key);
    }
    p.recs.push(r);
    p.days++;
    if (r.type) p.types[r.type] = (p.types[r.type] || 0) + 1;
    if (r.off) { p.off++; return; }
    p.work++;
    if (r.isRetail) p.retailDays++;
    if (r.isSearch) p.searchDays++;
    if (r.isVisit) p.visitDays++;
    p.tc += r.tcN; p.pc += r.pcN; p.cbox += r.cboxN;
    p.search += num(r.search); p.visit += num(r.visit);
    if (r.planYN !== "unknown") { p.planKnown++; if (r.planYN === "yes") p.planYes++; }
    var fl = allFlags(r);
    p.flags += fl.length;
    if (fl.length) p.flaggedDays++;
    fl.forEach(function (f) {
      p.groups[FLAG_GROUP[f.key]] = (p.groups[FLAG_GROUP[f.key]] || 0) + 1;
    });
    [["login", r.loginM], ["logout", r.logoutM], ["first", r.firstM], ["last", r.lastM], ["active", r.activeMin]].forEach(function (x) {
      if (x[1] != null && (x[0] !== "active" || x[1] > 0)) { p.t[x[0]][0] += x[1]; p.t[x[0]][1]++; }
    });
  });
  return order.map(function (k) {
    var p = map[k];
    p.prod = pct(p.pc, p.tc);
    p.avg = {
      loginM: avgOf(p.t.login[0], p.t.login[1]), logoutM: avgOf(p.t.logout[0], p.t.logout[1]),
      firstM: avgOf(p.t.first[0], p.t.first[1]), lastM: avgOf(p.t.last[0], p.t.last[1]),
      activeMin: avgOf(p.t.active[0], p.t.active[1])
    };
    return p;
  });
}

// ---------- Load data ----------
function load() {
  if (state.loading) return;
  state.loading = true;
  fetch(DATA_URL + "?t=" + Date.now(), { cache: "no-store" })
    .then(function (res) {
      return res.json().catch(function () {
        throw new Error("The data endpoint " + DATA_URL + " did not return JSON (" + res.status + "). Check that the api folder is deployed.");
      }).then(function (body) {
        if (!res.ok) throw new Error(body.error || "Could not load the sheet (" + res.status + ").");
        return body;
      });
    })
    .then(function (body) {
      state.days = (body.tabs || [])
        .filter(function (t) { return t.date; })
        .map(function (t) { return parseDay(t.date, t.values); })
        .filter(function (d) { return d.rows.length; })
        .sort(function (a, b) { return a.iso < b.iso ? -1 : 1; });
      state.teamOf = {};
      state.inactive = {};
      (body.staff || []).forEach(function (s) {
        if (s.team) state.teamOf[personKey(s.name)] = s.team;
        if (s.active === false) state.inactive[personKey(s.name)] = true;
      });
      if (!state.range) state.range = defaultRange();
      state.error = "";
    })
    .catch(function (e) { state.error = e.message || String(e); })
    .then(function () {
      state.loading = false;
      renderAll();
    });
}

// Clear AI reviews an earlier version of this page saved in the browser
try {
  Object.keys(localStorage).forEach(function (k) { if (k.indexOf("dwc-ai-") === 0) localStorage.removeItem(k); });
} catch (_) {}

// ---------- Small HTML pieces ----------
function typeTag(type) {
  var t = norm(type), cls = "other";
  if (/retail/.test(t)) cls = "retail";
  else if (/search/.test(t)) cls = "search";
  else if (/meet/.test(t)) cls = "meet";
  else if (/distributor|visit/.test(t)) cls = "visit";
  else if (isOff(t)) cls = "off";
  return '<span class="dw-type dw-type--' + cls + '">' + esc(type || "Not filled") + "</span>";
}
function planMark(r) {
  if (r.off) return '<span class="dw-plan dw-plan--unknown">—</span>';
  if (r.planYN === "unknown") return '<span class="dw-plan dw-plan--unknown">' + esc(r.plan && r.plan !== "#N/A" ? r.plan : "—") + "</span>";
  return '<span class="dw-plan dw-plan--' + r.planYN + '">' + (r.planYN === "yes" ? "Followed" : "Not followed") + "</span>";
}
function val(r, k, text) {
  var v = text != null ? text : r[k];
  if (v === "" || v == null) return '<span class="dw-muted">—</span>';
  return '<span class="' + (r.bad[k] ? "dw-bad" : "") + '">' + esc(v) + "</span>";
}
function flagList(flags) {
  if (!flags.length) return '<span class="dw-ok">No flags</span>';
  return '<ul class="dw-flags">' + flags.map(function (f) {
    return '<li class="dw-flag">' + esc(f.text) + "</li>";
  }).join("") + "</ul>";
}
// Flags counted over several days: "Late or missing log-in ×4"
function groupList(p) {
  var items = Object.keys(p.groups).sort(function (a, b) { return p.groups[b] - p.groups[a]; }).map(function (g) {
    return '<li class="dw-flag">' + esc(g) + (p.work > 1 ? ' <span class="dw-flag__n">×' + p.groups[g] + "</span>" : "") + "</li>";
  });
  if (!items.length) return p.work ? '<span class="dw-ok">No flags</span>' : '<span class="dw-muted">—</span>';
  return '<ul class="dw-flags">' + items.join("") + "</ul>";
}
function dayStrip(r, prefix) {
  var span = DAY_END - DAY_START;
  function pos(m) { return Math.min(100, Math.max(0, ((m - DAY_START) / span) * 100)) + "%"; }
  function width(a, b) { return Math.max(0.6, Math.min(100, ((b - a) / span) * 100)) + "%"; }
  var track = "";
  [9, 12, 15, 18, 21].forEach(function (h) { track += '<i class="dw-strip__tick" style="left:' + pos(h * 60) + '"></i>'; });
  track += '<span class="dw-strip__target" style="left:' + pos(toMinutes(RULES.loginAfter)) + ";width:" +
    width(toMinutes(RULES.loginAfter), toMinutes(RULES.logoutBefore)) + '"></span>';
  if (r.loginM != null && r.logoutM != null) track += '<span class="dw-strip__work" style="left:' + pos(r.loginM) + ";width:" + width(r.loginM, r.logoutM) + '"></span>';
  if (r.loginM != null && r.logoutM == null) track += '<span class="dw-strip__open" style="left:' + pos(r.loginM) + '" title="No log-out recorded"></span>';
  if (r.firstM != null && r.lastM != null) track += '<span class="dw-strip__active" style="left:' + pos(r.firstM) + ";width:" + width(r.firstM, r.lastM) + '"></span>';
  var text;
  if (r.loginM != null) {
    text = (prefix ? '<span class="dw-muted">' + prefix + "</span>" : "") +
      '<span class="' + (r.bad.login ? "dw-bad" : "") + '">' + fmtClock(r.loginM) + '</span><span class="dw-strip__sep">to</span>' +
      '<span class="' + (r.bad.logout ? "dw-bad" : "") + '">' + (r.logoutM != null ? fmtClock(r.logoutM) : esc(r.logout || "no log-out")) + "</span>" +
      (r.activeMin != null ? '<span class="dw-strip__active-text">Active ' + fmtDur(r.activeMin) + "</span>" : "");
  } else {
    text = '<span class="' + (r.off ? "dw-muted" : "dw-bad") + '">No log-in</span>';
  }
  return '<div class="dw-strip"><div class="dw-strip__track">' + track + '</div><div class="dw-strip__text">' + text + "</div></div>";
}
// The average day of a person, drawn with the same timeline
function avgStrip(p) {
  if (!p.work) return '<span class="dw-muted">Not working</span>';
  var a = p.avg;
  var r = { loginM: a.loginM, logoutM: a.logoutM, firstM: a.firstM, lastM: a.lastM, activeMin: a.activeMin, off: false, logout: "", bad: {
    login: a.loginM != null && a.loginM > toMinutes(RULES.loginAfter),
    logout: a.logoutM != null && a.logoutM < toMinutes(RULES.logoutBefore) } };
  return dayStrip(r, p.work > 1 ? "Avg" : "");
}
function sortBtn(id, label) {
  return '<button type="button" class="dw-sort' + (state.sort === id ? " is-on" : "") + '" data-sort="' + id + '">' + label + "</button>";
}
function sortBar(items) {
  return '<div class="dw-sortbar"><span class="dw-sortbar__label">Sort by</span>' + items.map(function (it) { return sortBtn(it[0], it[1]); }).join("") + "</div>";
}
function teamLabel(name) { return '<span class="dw-teamlabel">' + esc(name) + "</span>"; }
function nameButton(id, name) {
  return '<button type="button" class="dw-name" title="Open ' + esc(displayName(name)) + '\'s page">' + esc(displayName(name)) + '<span class="dw-caret" aria-hidden="true">›</span></button>';
}

// ---------- Team view: one day ----------
function teamDayView(recs) {
  var SORTS = {
    name: function (a, b) { return a.name.localeCompare(b.name); },
    tc: function (a, b) { return b.tcN - a.tcN; },
    pc: function (a, b) { return b.pcN - a.pcN; },
    flags: function (a, b) { return allFlags(b).length - allFlags(a).length; },
    login: function (a, b) { return (a.loginM == null ? 9999 : a.loginM) - (b.loginM == null ? 9999 : b.loginM); }
  };
  var by = SORTS[state.sort] || SORTS.name;
  // people who were off (absent, leave, holiday) go last, so their short cards don't leave gaps
  var rows = applyFilters(recs).filter(function (r) { return !state.onlyFlagged || allFlags(r).length; })
    .sort(function (a, b) { return ((a.off && !allFlags(a).length) - (b.off && !allFlags(b).length)) || by(a, b); });
  if (!recs.length) return '<p class="dw-empty">No entries for this day.</p>';
  if (!rows.length) return '<p class="dw-empty">No one matches these filters.</p>';

  var html = sortBar([["name", "Name"], ["flags", "Red flags"], ["tc", "TC"], ["pc", "PC"]]);
  html += '<div class="dw-cards">' + rows.map(function (r) {
    var id = r.iso + "|" + r.key, flags = allFlags(r);
    var head = '<div class="dw-card__head">' + nameButton(id, r.name) + teamLabel(teamName(r)) + typeTag(r.type) +
      (flags.length ? '<span class="dw-card__count">' + flags.length + " flag" + (flags.length > 1 ? "s" : "") + "</span>" : "") + "</div>";
    if (r.off && !flags.length) return '<article class="dw-card is-off" data-row="' + esc(id) + '">' + head + "</article>";
    var stats = statsGrid([
      ["TC", val(r, "tc", r.tc || "0")], ["PC", val(r, "pc", r.pc || "0")],
      ["C Box", val(r, "cbox", r.cbox || "0")],
      ["S / V", [val(r, "search", r.search || "0"), val(r, "visit", r.visit || "0")].join("/")]
    ]);
    var checks = '<p class="dw-card__checks"><span><b>Beat plan</b> ' + planMark(r) + "</span></p>";
    var remarks = r.remarks ? '<p class="dw-card__remarks dw-pre">' + esc(r.remarks) + "</p>" : "";
    return '<article class="dw-card' + (flags.length ? " is-flagged" : "") + '" data-row="' + esc(id) + '">' + head +
      stats + checks + yesList(r) + remarks + "</article>";
  }).join("") + "</div>";
  return html;
}
function statsGrid(items) {
  return '<div class="dw-stats" style="grid-template-columns:repeat(' + items.length + ',1fr)">' + items.map(function (it) {
    return '<div class="dw-stat"><span class="dw-stat__label">' + it[0] + '</span><span class="dw-stat__value dw-num">' + it[1] + "</span></div>";
  }).join("") + "</div>";
}
function detailPanel(r) {
  var items = COLUMNS.map(function (c) {
    return '<div class="dw-detail__item"><dt>' + esc(c[0]) + "</dt><dd>" + val(r, c[1]) + "</dd></div>";
  }).join("");
  items += '<div class="dw-detail__item"><dt>Team</dt><dd>' + esc(teamName(r)) + "</dd></div>";
  items += '<div class="dw-detail__item"><dt>Time logged in</dt><dd>' + fmtDur(r.workMin) + "</dd></div>";
  items += '<div class="dw-detail__item"><dt>Active time (first to last activity)</dt><dd>' + fmtDur(r.activeMin) + "</dd></div>";
  return '<div class="dw-detail"><dl class="dw-detail__grid">' + items + "</dl></div>";
}
// ---------- Team view: several days ----------
function sortPeople(people) {
  var avgFirst = function (p, f) { return p.work ? p[f] / p.work : -1; };
  var SORTS = {
    name: function (a, b) { return a.name.localeCompare(b.name); },
    tc: function (a, b) { return state.mode === "avg" ? avgFirst(b, "tc") - avgFirst(a, "tc") : b.tc - a.tc; },
    pc: function (a, b) { return state.mode === "avg" ? avgFirst(b, "pc") - avgFirst(a, "pc") : b.pc - a.pc; },
    flags: function (a, b) { return state.mode === "avg" ? avgFirst(b, "flags") - avgFirst(a, "flags") : b.flags - a.flags; },
    login: function (a, b) { return (a.avg.loginM == null ? 9999 : a.avg.loginM) - (b.avg.loginM == null ? 9999 : b.avg.loginM); }
  };
  var by = SORTS[state.sort] || SORTS.name;
  return people.sort(function (a, b) { return (!a.work - !b.work) || by(a, b); });
}
function personDays(p) {
  var rows = p.recs.slice().sort(function (a, b) { return a.iso < b.iso ? -1 : 1; }).map(function (r) {
    return "<tr" + (r.off ? ' class="is-off"' : "") + '><td><button type="button" class="dw-goto" data-goto="' + r.iso + '">' + shortDate(r.iso) + "</button></td>" +
      "<td>" + typeTag(r.type) + "</td>" +
      '<td class="dw-r dw-num">' + val(r, "tc", r.tc || "0") + '</td><td class="dw-r dw-num">' + val(r, "pc", r.pc || "0") + "</td>" +
      '<td class="dw-r dw-num">' + val(r, "cbox", r.cbox || "0") + "</td>" +
      '<td class="dw-num">' + (r.loginM != null ? '<span class="' + (r.bad.login ? "dw-bad" : "") + '">' + fmtClock(r.loginM) + "</span>" : '<span class="dw-muted">—</span>') + "</td>" +
      '<td class="dw-num">' + (r.logoutM != null ? '<span class="' + (r.bad.logout ? "dw-bad" : "") + '">' + fmtClock(r.logoutM) + "</span>" : '<span class="dw-muted">—</span>') + "</td></tr>";
  }).join("");
  return '<div class="dw-perday"><table><thead><tr><th>Date</th><th>Type</th><th class="dw-r">TC</th><th class="dw-r">PC</th>' +
    '<th class="dw-r">C Box</th><th>Log-in</th><th>Log-out</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
}
function teamRangeView(recs) {
  var people = sortPeople(aggregate(applyFilters(recs)).filter(function (p) { return !state.onlyFlagged || p.flags > 0; }));
  if (!recs.length) return '<p class="dw-empty">No entries in these dates.</p>';
  if (!people.length) return '<p class="dw-empty">No one matches these filters.</p>';
  var w = modeWord(), wr = modeWordRetail(), nDays = dayCount(recs);
  var html = sortBar([["name", "Name"], ["flags", "Red flags"], ["tc", "TC"], ["pc", "PC"]]);
  html += '<div class="dw-cards">' + people.map(function (p) {
    var id = "p|" + p.key;
    var head = '<div class="dw-card__head">' + nameButton(id, p.name) + teamLabel(p.team) +
      (p.flags ? '<span class="dw-card__count">' + (state.mode === "avg" ? round1(p.flags / (p.work || 1)) + " flags / day" : p.flags + " flag" + (p.flags > 1 ? "s" : "")) + "</span>" : "") + "</div>";
    if (!p.work) return '<article class="dw-card is-off" data-row="' + esc(id) + '">' + head +
      '<p class="dw-card__checks"><span><b>Worked</b> 0 of ' + nDays + " day" + (nDays === 1 ? "" : "s") + "</span>" + (p.off ? "<span><b>Absent / leave</b> " + p.off + "</span>" : "") + "</p></article>";
    var days = statsGrid([
      ["Worked", p.work + "/" + nDays], ["Retail days", String(p.retailDays || 0)],
      ["Flag days", '<span class="' + (p.flaggedDays ? "dw-bad" : "") + '">' + p.flaggedDays + "/" + p.work + "</span>"], ["Active", fmtDur(p.avg.activeMin)]
    ]);
    var stats = statsGrid([
      ["TC", showNum(p.tc, p.retailDays)], ["PC", showNum(p.pc, p.retailDays)],
      ["C Box", showNum(p.cbox, p.retailDays)], ["S / V", smv(p).join("/")]
    ]);
    var plan = '<p class="dw-card__checks"><span><b>Beat plan followed</b> ' + (p.planKnown ? p.planYes + " of " + p.planKnown + " day" + (p.planKnown === 1 ? "" : "s") : "—") + "</span></p>";
    return '<article class="dw-card' + (p.flags ? " is-flagged" : "") + '" data-row="' + esc(id) + '">' + head +
      days + stats + plan + yesListRange(p.recs) + "</article>";
  }).join("") + "</div>";
  return html;
}

// ---------- One red flag: everyone who got it, and on which dates ----------
function flagView(recs) {
  var key = state.flagFilter, title = FLAG_GROUP[key] || key;
  var map = {}, order = [], times = 0;
  applyFilters(recs).forEach(function (r) {
    var hits = allFlags(r).filter(function (f) { return f.key === key; });
    if (!hits.length) return;
    var p = map[r.key];
    if (!p) { p = map[r.key] = { key: r.key, name: r.name, team: teamName(r), days: [] }; order.push(r.key); }
    p.days.push({ iso: r.iso, text: hits.map(function (f) { return f.text; }).join("; ") });
    times++;
  });
  var people = order.map(function (k) { return map[k]; }).sort(function (a, b) {
    return b.days.length - a.days.length || displayName(a.name).localeCompare(displayName(b.name));
  });
  var html = '<div class="dw-flaghead"><h2 class="dw-h2">' + esc(title) + '</h2><p class="dw-sub">' +
    people.length + " " + (people.length === 1 ? "person" : "people") + " · " + times + " time" + (times === 1 ? "" : "s") +
    " · " + esc(rangeLabel(state.range)) + "</p></div>";
  if (!people.length) return html + '<p class="dw-empty">No one has this red flag in these dates.</p>';
  html += '<div class="dw-cards">' + people.map(function (p) {
    var id = "p|" + p.key;
    var head = '<div class="dw-card__head">' + nameButton(id, p.name) + teamLabel(p.team) +
      '<span class="dw-card__count">' + p.days.length + " day" + (p.days.length > 1 ? "s" : "") + "</span></div>";
    var dates = '<ul class="dw-fdates">' + p.days.sort(function (a, b) { return a.iso < b.iso ? 1 : -1; }).map(function (d) {
      var dt = dateOf(d.iso), detail = d.text !== title ? d.text : "";
      return '<li class="dw-fdate"><b>' + WEEKDAYS[dt.getDay()] + ", " + shortDate(d.iso) + "</b>" +
        (detail ? '<span class="dw-fdate__text">' + esc(detail) + "</span>" : "") + "</li>";
    }).join("") + "</ul>";
    return '<article class="dw-card is-flagged" data-row="' + esc(id) + '">' + head + dates + "</article>";
  }).join("") + "</div>";
  return html;
}

// ---------- One person's page (opened by clicking a name) ----------
function personView(key) {
  // all of this person's rows in the selected dates (the team filter doesn't hide their own page)
  var recs = [];
  daysInRange().forEach(function (d) { d.rows.forEach(function (r) { if (r.key === key && !state.inactive[key]) recs.push(r); }); });
  var known = null;
  for (var i = state.days.length - 1; i >= 0 && !known; i--) {
    for (var j = 0; j < state.days[i].rows.length; j++) if (state.days[i].rows[j].key === key) { known = state.days[i].rows[j]; break; }
  }
  var name = displayName(known ? known.name : key);
  var team = known ? teamName(known) : "";
  var head = '<div class="dw-person-head"><button type="button" class="dw-back" data-back>← All sales people</button>' +
    '<div class="dw-person-title"><h2 class="dw-person-name">' + esc(name) + "</h2>" +
    '<p class="dw-sub">' + (team ? esc(team) + " · " : "") + esc(rangeLabel(state.range)) + "</p></div></div>";
  if (!known) return head + '<p class="dw-empty">This person is not in the sheet.</p>';
  if (!recs.length) return head + '<p class="dw-empty">No entries for ' + esc(name) + " in these dates. Pick other dates above.</p>";

  var p = aggregate(recs)[0];
  var nDays = daysInRange().length;
  var single = recs.length === 1;
  var avg = state.mode === "avg";
  var lateIn = p.avg.loginM != null && p.avg.loginM > toMinutes(RULES.loginAfter);
  var earlyOut = p.avg.logoutM != null && p.avg.logoutM < toMinutes(RULES.logoutBefore);
  var wr = single ? "" : modeWordRetail(), w = single ? "" : modeWord();
  function tile(label, value, sub, cls) {
    return '<div class="dw-ptile"><dt>' + label + '</dt><dd class="dw-num ' + (cls || "") + '">' + value + "</dd>" + (sub ? '<span class="dw-ptile__sub">' + sub + "</span>" : "") + "</div>";
  }
  var tiles = single
    ? [tile("Type", typeTag(recs[0].type)),
       tile("TC", val(recs[0], "tc", recs[0].tc || "0")), tile("PC", val(recs[0], "pc", recs[0].pc || "0")),
       tile("C Box", val(recs[0], "cbox", recs[0].cbox || "0")),
       tile("Search / Visit", [val(recs[0], "search", recs[0].search || "0"), val(recs[0], "visit", recs[0].visit || "0")].join(" / ")),
       tile("Beat plan", planMark(recs[0])),
       tile("Log-in", recs[0].loginM != null ? fmtClock(recs[0].loginM) : "—", "", recs[0].bad.login ? "dw-bad" : ""),
       tile("Log-out", recs[0].logoutM != null ? fmtClock(recs[0].logoutM) : "—", "", recs[0].bad.logout ? "dw-bad" : ""),
       tile("Active time", fmtDur(recs[0].activeMin), "first to last activity"),
       tile("Red flags", p.flags, "", p.flags ? "dw-bad" : "dw-okv")]
    : [tile("Worked", p.work + " of " + nDays, "days with data" + (p.off ? " · " + p.off + " absent / leave" : "")),
       tile("TC", showNum(p.tc, p.retailDays), wr), tile("PC", showNum(p.pc, p.retailDays), wr),
       tile("C Box", showNum(p.cbox, p.retailDays), wr),
       tile("Search / Visit", smv(p).join(" / "), w),
       tile("Beat plan followed", p.planKnown ? p.planYes + " of " + p.planKnown : "—", "days"),
       tile("Avg log-in", p.avg.loginM != null ? fmtClock(p.avg.loginM) : "—", "", lateIn ? "dw-bad" : ""),
       tile("Avg log-out", p.avg.logoutM != null ? fmtClock(p.avg.logoutM) : "—", "", earlyOut ? "dw-bad" : ""),
       tile("Avg active time", fmtDur(p.avg.activeMin), "first to last activity"),
       tile("Red flags", avg ? (p.work ? round1(p.flags / p.work) : "—") : p.flags, avg ? "per working day · " + p.flags + " in all" : "on " + p.flaggedDays + " day" + (p.flaggedDays === 1 ? "" : "s"), p.flags ? "dw-bad" : "dw-okv")];
  var html = head + '<dl class="dw-ptiles">' + tiles.join("") + "</dl>";

  if (p.flags) html += '<section class="dw-panel dw-pflags"><h2 class="dw-h2">Red flags</h2>' +
    (single ? flagList(allFlags(recs[0])) : groupList(p)) + "</section>";

  if (single) {
    html += '<section class="dw-panel"><h2 class="dw-h2">The day</h2><div class="dw-pstrip">' + dayStrip(recs[0]) + "</div></section>";
    html += '<section class="dw-panel"><h2 class="dw-h2">Every column</h2>' + detailPanel(recs[0]) + "</section>";
    return html;
  }
  // one bar per date in the selected range; days off count as no bar
  var byIso = {};
  recs.forEach(function (r) { byIso[r.iso] = r; });
  var days = daysInRange().filter(function (d) { return byIso[d.iso]; }).map(function (d) { return { iso: d.iso, r: byIso[d.iso] }; });
  function work(f) { return function (d) { return d.r.off ? null : f(d.r); }; }
  var charts = [
    { title: "TC", sub: "per day", v: work(function (r) { return r.tcN; }) },
    { title: "PC", sub: "per day", v: work(function (r) { return r.pcN; }) },
    { title: "C Box", sub: "per day", v: work(function (r) { return r.cboxN; }) },
    { title: "Search", sub: "per day", v: work(function (r) { return num(r.search); }) },
    { title: "Red flags", sub: "per day", v: function (d) { return allFlags(d.r).length; }, bad: true }
  ];
  html += '<div class="dw-homebar"><h2 class="dw-h2">Day wise</h2>' +
    '<a class="dw-gocards" href="#person=' + encodeURIComponent(key) + '&dates">Date cards <span aria-hidden="true">→</span></a></div>' +
    chartsGrid(days, charts, true);
  return html;
}
// A person's dates as cards, newest first (#person=NAME&dates)
function personDatesView(key) {
  var recs = [];
  daysInRange().forEach(function (d) { d.rows.forEach(function (r) { if (r.key === key && !state.inactive[key]) recs.push(r); }); });
  var known = null;
  for (var i = state.days.length - 1; i >= 0 && !known; i--) {
    for (var j = 0; j < state.days[i].rows.length; j++) if (state.days[i].rows[j].key === key) { known = state.days[i].rows[j]; break; }
  }
  var name = displayName(known ? known.name : key);
  var team = known ? teamName(known) : "";
  var html = '<div class="dw-person-head"><a class="dw-back" data-back-person href="#person=' + encodeURIComponent(key) + '">← ' + esc(name) + "</a>" +
    '<div class="dw-person-title"><h2 class="dw-person-name">' + esc(name) + " · dates</h2>" +
    '<p class="dw-sub">' + (team ? esc(team) + " · " : "") + esc(rangeLabel(state.range)) + "</p></div></div>";
  if (!recs.length) return html + '<p class="dw-empty">No entries for ' + esc(name) + " in these dates. Pick other dates above.</p>";
  html += '<div class="dw-cards">' + recs.sort(function (a, b) { return a.iso < b.iso ? 1 : -1; }).map(function (r) {
    var flags = allFlags(r), dt = dateOf(r.iso);
    var head = '<div class="dw-card__head"><button type="button" class="dw-name" data-goto="' + r.iso + '" title="Open this day">' +
      WEEKDAYS[dt.getDay()] + ", " + shortDate(r.iso) + "</button>" + typeTag(r.type) +
      (flags.length ? '<span class="dw-card__count">' + flags.length + " flag" + (flags.length > 1 ? "s" : "") + "</span>" : "") + "</div>";
    if (r.off && !flags.length) return '<article class="dw-card is-off">' + head + "</article>";
    var stats = statsGrid([
      ["TC", val(r, "tc", r.tc || "0")], ["PC", val(r, "pc", r.pc || "0")],
      ["C Box", val(r, "cbox", r.cbox || "0")],
      ["S / V", [val(r, "search", r.search || "0"), val(r, "visit", r.visit || "0")].join("/")]
    ]);
    var times = '<p class="dw-card__checks"><span><b>Log-in</b> ' +
      (r.loginM != null ? '<span class="' + (r.bad.login ? "dw-bad" : "") + '">' + fmtClock(r.loginM) + "</span>" : '<span class="dw-muted">—</span>') +
      "</span><span><b>Log-out</b> " +
      (r.logoutM != null ? '<span class="' + (r.bad.logout ? "dw-bad" : "") + '">' + fmtClock(r.logoutM) + "</span>" : '<span class="dw-muted">—</span>') +
      "</span><span><b>Beat plan</b> " + planMark(r) + "</span></p>";
    // every red flag as a red box under the beat plan line; TC, PC, C Box and search + visit are left out
    // and log-in / log-out, because they already show in red on the card; a question answered Yes reads "Photo is wrong or missing"
    var chipFlags = flags.filter(function (f) { return !NUMBER_FLAGS[f.key]; }).map(function (f) {
      return CHECK_YES[f.key] && isYes(r[f.key]) ? { key: f.key, text: CHECK_YES[f.key] } : f;
    });
    var fl = chipFlags.length ? '<div class="dw-card__flags">' + flagList(chipFlags) + "</div>" : "";
    var remarks = r.remarks ? '<p class="dw-card__remarks dw-pre">' + esc(r.remarks) + "</p>" : "";
    return '<article class="dw-card' + (flags.length ? " is-flagged" : "") + '">' + head + stats + times + fl + remarks + "</article>";
  }).join("") + "</div>";
  return html;
}

// ---------- Summary view (each person + calls by day, for the selected dates) ----------
// ---------- Home page: one bar chart per measure, a bar per date ----------
function monthsOf(days) {
  var seen = [];
  days.forEach(function (d) { var m = dateOf(d.iso); var t = MONTH_LONG[m.getMonth()] + " " + m.getFullYear(); if (seen.indexOf(t) < 0) seen.push(t); });
  return seen.join(" – ");
}
function homeView(recs) {
  if (!recs.length) return '<p class="dw-empty">No entries in these dates.</p>';
  var avg = state.mode === "avg";
  // add up each date (people who were off don't count)
  var byDay = {};
  recs.forEach(function (r) {
    var d = byDay[r.iso] || (byDay[r.iso] = { iso: r.iso, work: 0, retail: 0, searchDays: 0, visitDays: 0, svDays: 0, tc: 0, pc: 0, cbox: 0, search: 0, visit: 0, flags: 0 });
    d.flags += allFlags(r).length;
    if (r.off) return;
    d.work++;
    if (r.isRetail) d.retail++;
    if (r.isSearch) d.searchDays++;
    if (r.isVisit) d.visitDays++;
    if (r.isSearch || r.isVisit) d.svDays++;
    d.tc += r.tcN; d.pc += r.pcN; d.cbox += r.cboxN; d.search += num(r.search); d.visit += num(r.visit);
  });
  var days = Object.keys(byDay).sort().map(function (k) { return byDay[k]; });
  function val(sum, n) { return avg ? (n ? sum / n : null) : sum; }
  var charts = [
    { title: "TC", sub: avg ? "avg per person retailing" : "team total", v: function (d) { return val(d.tc, d.retail); } },
    { title: "PC", sub: avg ? "avg per person retailing" : "team total", v: function (d) { return val(d.pc, d.retail); } },
    { title: "C Box", sub: avg ? "avg per person retailing" : "team total", v: function (d) { return val(d.cbox, d.retail); } },
    { title: "Search + Visit", sub: avg ? "avg per person searching or visiting" : "team total", v: function (d) { return val(d.search + d.visit, d.svDays); } },
    { title: "Search", sub: avg ? "avg per person searching" : "team total", v: function (d) { return val(d.search, d.searchDays); } },
    { title: "Visit", sub: avg ? "avg per person visiting" : "team total", v: function (d) { return val(d.visit, d.visitDays); } },
    { title: "Red flags", sub: avg ? "per person working" : "team total", v: function (d) { return val(d.flags, d.work); }, bad: true }
  ];
  return '<div class="dw-homebar"><h2 class="dw-h2">Day wise</h2>' +
    '<a class="dw-gocards" href="#people">Sales person cards <span aria-hidden="true">→</span></a></div>' +
    chartsGrid(days, charts, avg);
}
// A grid of bar charts, one bar per date. days: [{iso,...}], charts: [{title, sub, v(day), bad}]
function chartsGrid(days, charts, decimals) {
  var html = '<div class="dw-charts' + (days.length > 10 ? " dw-charts--dense" : "") + '">';
  // with many days, write every 2nd or 3rd date under the bars so they don't overlap
  var labelStep = days.length > 24 ? 3 : days.length > 12 ? 2 : 1;
  charts.forEach(function (c) {
    var rows = days.map(function (d) { return { d: d, v: c.v(d) }; });
    var max = Math.max.apply(null, [0].concat(rows.map(function (x) { return x.v || 0; })));
    html += '<section class="dw-panel dw-chart"><h3 class="dw-chart__title">' + c.title + ' <span class="dw-chart__sub">' + c.sub + "</span></h3>" +
      '<div class="dw-vbars">' + rows.map(function (x, i) {
        var dt = dateOf(x.d.iso);
        var h = max > 0 && x.v ? (x.v / max) * 100 : 0;
        var shown = x.v == null ? "—" : decimals ? round1(x.v) : round2(x.v);
        var hideDay = labelStep > 1 && i % labelStep !== 0;
        return '<button type="button" class="dw-vbar' + (hideDay ? " dw-vbar--nolabel" : "") + '" data-goto="' + x.d.iso + '" title="' + esc(WEEKDAYS[dt.getDay()] + ", " + shortDate(x.d.iso) + ": " + shown) + '">' +
          '<span class="dw-vbar__val dw-num' + (c.bad && x.v > 0 ? " dw-bad" : "") + '">' + shown + "</span>" +
          '<span class="dw-vbar__track"><span class="dw-vbar__fill' + (c.bad ? " dw-vbar__fill--bad" : "") + '" style="height:' + h + '%"></span></span>' +
          '<span class="dw-vbar__day">' + dt.getDate() + '</span><span class="dw-vbar__wd">' + WEEKDAYS[dt.getDay()].slice(0, 2) + "</span></button>";
      }).join("") + "</div>" +
      '<p class="dw-vbars__month">' + monthsOf(days) + "</p></section>";
  });
  return html + "</div>";
}

// ---------- Calendar ----------
function renderCalendar() {
  var el = $("calendar");
  $("rangeBtn").setAttribute("aria-expanded", state.cal.open);
  if (!state.cal.open) { el.hidden = true; return; }
  var month = state.cal.month;
  var first = dateOf(month + "-01");
  var startPad = first.getDay();
  var last = dateOf(monthEnd(month + "-01")).getDate();
  var hasData = {};
  state.days.forEach(function (d) { hasData[d.iso] = true; });
  var today = todayIso(), r = state.range, pend = state.cal.pending;

  var cells = "";
  for (var i = 0; i < startPad; i++) cells += '<span class="dw-cal__blank"></span>';
  for (var d = 1; d <= last; d++) {
    var iso = month + "-" + pad2(d);
    var cls = ["dw-cal__day"];
    if (hasData[iso]) cls.push("has-data");
    if (iso === today) cls.push("is-today");
    if (pend) {
      if (iso === pend) cls.push("is-pending");
    } else if (r && iso >= r.from && iso <= r.to) {
      cls.push("in-range");
      if (iso === r.from) cls.push("is-start");
      if (iso === r.to) cls.push("is-end");
    }
    cells += '<button type="button" class="' + cls.join(" ") + '" data-day="' + iso + '">' + d + "</button>";
  }
  var hint = pend ? "Now tap the end day, or tap " + shortDate(pend) + " again for just that day."
    : "Tap a start day and an end day. Tap a day twice for a single day.";
  el.innerHTML =
    '<div class="dw-cal__head"><button type="button" class="dw-cal__nav" data-cal="prev" aria-label="Previous month">‹</button>' +
    '<span class="dw-cal__title">' + MONTH_LONG[first.getMonth()] + " " + first.getFullYear() + "</span>" +
    '<button type="button" class="dw-cal__nav" data-cal="next" aria-label="Next month">›</button></div>' +
    '<div class="dw-cal__grid">' + WEEKDAYS.map(function (w) { return '<span class="dw-cal__wd">' + w.slice(0, 2) + "</span>"; }).join("") + cells + "</div>" +
    '<p class="dw-cal__hint">' + hint + "</p>" +
    '<div class="dw-cal__presets">' +
    [["today", "Today"], ["yesterday", "Yesterday"], ["last7", "Last 7 days"], ["thisMonth", "This month"], ["lastMonth", "Last month"]].map(function (p) {
      return '<button type="button" class="dw-cal__preset" data-preset="' + p[0] + '">' + p[1] + "</button>";
    }).join("") + "</div>";
  el.hidden = false;
}
function setRange(from, to) {
  if (from > to) { var t = from; from = to; to = t; }
  state.range = { from: from, to: to };
  state.cal.open = false;
  state.cal.pending = null;
  state.open = {};
  renderAll();
}
function presetRange(name) {
  var t = todayIso();
  if (name === "today") return setRange(t, t);
  if (name === "yesterday") { var y = addDays(t, -1); return setRange(y, y); }
  if (name === "last7") return setRange(addDays(t, -6), t);
  if (name === "thisMonth") return setRange(monthStart(t), t);
  if (name === "lastMonth") { var lm = addDays(monthStart(t), -1); return setRange(monthStart(lm), lm); }
}
// ‹ › next to the date: move by a whole month, or by the length of the range
function stepRange(dir) {
  var r = state.range;
  if (!r) return;
  var wholeMonth = r.from === monthStart(r.from) && (r.to === monthEnd(r.from) || (r.to === todayIso() && r.from === monthStart(r.to)));
  if (wholeMonth) {
    var d = dateOf(r.from);
    d.setMonth(d.getMonth() + dir);
    var from = isoOf(d), to = monthEnd(from);
    if (to > todayIso() && from <= todayIso()) to = todayIso();
    return setRange(from, to);
  }
  var len = daysBetween(r.from, r.to) + 1;
  setRange(addDays(r.from, dir * len), addDays(r.to, dir * len));
}

// ---------- Rendering ----------
var $ = function (id) { return document.getElementById(id); };

function renderControls() {
  $("rangeLabel").textContent = rangeLabel(state.range);
  document.querySelectorAll(".dw-mode__btn").forEach(function (b) {
    var on = b.getAttribute("data-mode") === state.mode;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", on);
  });
  var teams = {};
  Object.keys(state.teamOf).forEach(function (k) { teams[state.teamOf[k]] = true; });
  state.days.forEach(function (d) { d.rows.forEach(function (r) { teams[teamName(r)] = true; }); });
  var list = Object.keys(teams).sort(function (a, b) { return a === "No team" ? 1 : b === "No team" ? -1 : a.localeCompare(b); });
  if (state.team !== "all" && list.indexOf(state.team) < 0) state.team = "all";
  $("teamFilter").innerHTML = '<option value="all">All teams</option>' + list.map(function (t) {
    return '<option value="' + esc(t) + '"' + (t === state.team ? " selected" : "") + ">" + esc(t) + "</option>";
  }).join("");
}

function renderLedger() {
  var ledger = $("ledger");
  var recs = recordsInRange();
  if (!state.days.length || state.person) { ledger.hidden = true; return; }
  var people = {}, work = 0, off = 0, retail = 0, tc = 0, pc = 0, cbox = 0, planYes = 0, planKnown = 0, flags = 0, flaggedDays = 0, flaggedPeople = {}, inSum = 0, inN = 0;
  recs.forEach(function (r) {
    people[r.key] = true;
    if (r.off) { off++; return; }
    work++;
    if (r.isRetail) retail++;
    tc += r.tcN; pc += r.pcN; cbox += r.cboxN;
    if (r.planYN !== "unknown") { planKnown++; if (r.planYN === "yes") planYes++; }
    var n = allFlags(r).length;
    flags += n;
    if (n) { flaggedDays++; flaggedPeople[r.key] = true; }
    if (r.loginM != null) { inSum += r.loginM; inN++; }
  });
  var nPeople = Object.keys(people).length;
  var nDays = dayCount(recs);
  var avg = state.mode === "avg";
  function perDay(v) { return nDays ? round1(v / nDays) : "—"; }
  function per(v) { return work ? round1(v / work) : "—"; }
  function perRetail(v) { return retail ? round1(v / retail) : "—"; }
  var single = isSingleDay();
  var attendance = single
    ? [["No. of sales person present", work, ""]]
    : avg
      ? [["Days with data", nDays, ""], ["No. of sales person present per day", perDay(work), ""]]
      : [["Days with data", nDays, ""], ["Present (person-days)", work, ""]];
  var items = [["Sales people", nPeople, ""]].concat(attendance).concat([
    [avg ? "Avg TC per retailing day" : "Total calls (TC)", avg ? perRetail(tc) : tc, ""],
    [avg ? "Avg PC per retailing day" : "Productive calls (PC)", avg ? perRetail(pc) : pc, ""],
    [avg ? "Avg C Box per retailing day" : "C Box", avg ? perRetail(cbox) : round2(cbox), ""],
    [avg ? "Avg log-in time" : "Beat plan followed", avg ? (inN ? fmtClock(inSum / inN) : "—") : (planKnown ? planYes + " of " + planKnown : "—"),
      avg && inN && inSum / inN > toMinutes(RULES.loginAfter) ? "dw-bad" : ""],
    single || !avg
      ? ["People with red flags", Object.keys(flaggedPeople).length + " of " + nPeople, flaggedDays ? "dw-bad" : ""]
      : ["Red flags per person per day", per(flags), flags ? "dw-bad" : ""]
  ]);
  ledger.innerHTML = items.map(function (it) {
    return '<div class="dw-ledger__item"><dt>' + it[0] + '</dt><dd class="dw-num ' + it[2] + '">' + it[1] + "</dd></div>";
  }).join("");
  ledger.hidden = false;
}

// Sales person dropdown: everyone with entries in the chosen dates and team (inactive staff left out)
function renderPersonFilter() {
  var names = {};
  recordsInRange().forEach(function (r) { if (!names[r.key]) names[r.key] = displayName(r.name); });
  var keys = Object.keys(names).sort(function (a, b) { return names[a].localeCompare(names[b]); });
  if (state.personFilter !== "all" && keys.indexOf(state.personFilter) < 0) state.personFilter = "all";
  $("personFilter").innerHTML = '<option value="all">All sales persons</option>' + keys.map(function (k) {
    return '<option value="' + esc(k) + '"' + (k === state.personFilter ? " selected" : "") + ">" + esc(names[k]) + "</option>";
  }).join("");
}
// Holiday, Leave and Absent are one choice in the type list
var OFF_TYPE = "Holiday / Leave / Absent";
function renderTypeFilter() {
  var types = {};
  recordsInRange().forEach(function (r) { if (r.type) types[isOff(r.type) ? OFF_TYPE : r.type] = true; });
  var list = Object.keys(types).sort(function (a, b) { return (a === OFF_TYPE) - (b === OFF_TYPE) || a.localeCompare(b); });
  if (state.typeFilter !== "all" && list.indexOf(state.typeFilter) < 0) state.typeFilter = "all";
  $("typeFilter").innerHTML = '<option value="all">All types</option>' + list.map(function (t) {
    return '<option value="' + esc(t) + '"' + (t === state.typeFilter ? " selected" : "") + ">" + esc(t) + "</option>";
  }).join("");
}

// Red flag list: every rule, with how many times it was raised in the chosen dates and filters
function renderFlagFilter() {
  var counts = {};
  applyFilters(recordsInRange()).forEach(function (r) {
    allFlags(r).forEach(function (f) { counts[f.key] = (counts[f.key] || 0) + 1; });
  });
  var keys = Object.keys(FLAG_GROUP).filter(function (k) { return counts[k] || k === state.flagFilter; });
  $("flagFilter").innerHTML = '<option value="all">All red flags</option>' + keys.map(function (k) {
    return '<option value="' + k + '"' + (k === state.flagFilter ? " selected" : "") + ">" + esc(FLAG_GROUP[k]) + " (" + (counts[k] || 0) + ")</option>";
  }).join("");
}

function renderAlert() {
  var el = $("alert");
  if (!state.error) { el.hidden = true; return; }
  var hasData = state.days.length > 0;
  el.className = "dw-alert" + (hasData ? " dw-alert--soft" : "");
  el.textContent = hasData ? "Latest update failed, showing earlier data. " + state.error : state.error;
  el.hidden = false;
}

function renderContent() {
  var onCards = !state.person && state.view === "people";
  document.querySelector(".dw-toolbar").hidden = !onCards;
  var html;
  if (state.person && state.days.length) html = state.personDates && !isSingleDay() ? personDatesView(state.person) : personView(state.person);
  else if (!state.days.length) html = state.error ? "" : (state.loading ? '<p class="dw-empty">Loading the sheet…</p>' : '<p class="dw-empty">No entries in the sheet yet.</p>');
  else if (onCards) {
    var recs = recordsInRange();
    html = state.flagFilter !== "all" ? flagView(recs) : isSingleDay() ? teamDayView(recs) : teamRangeView(recs);
  } else html = homeView(recordsInRange());
  // Redrawing replaces the table's scroll box, which would jump back to the top.
  // Keep the scroll position (box and page) when only a row was opened, sorted or filtered, or the data refreshed.
  var key = (state.person ? "person:" + state.person + (state.personDates ? ":dates" : "") : state.view) + "|" + (state.range ? state.range.from + "|" + state.range.to : "");
  var same = renderContent.lastKey === key;
  renderContent.lastKey = key;
  var boxes = same ? Array.prototype.map.call(document.querySelectorAll("#content .dw-scroll"), function (b) {
    return [b.scrollTop, b.scrollLeft];
  }) : [];
  var pageY = window.scrollY, pageX = window.scrollX;
  var focusRow = document.activeElement && document.activeElement.closest && document.activeElement.closest("#content [data-row]");
  var focusId = focusRow ? focusRow.getAttribute("data-row") : null;

  $("content").innerHTML = html;

  if (!same) return;
  Array.prototype.forEach.call(document.querySelectorAll("#content .dw-scroll"), function (b, i) {
    if (boxes[i]) { b.scrollTop = boxes[i][0]; b.scrollLeft = boxes[i][1]; }
  });
  window.scrollTo(pageX, pageY);
  // keep keyboard focus on the name that was clicked, without scrolling to it
  if (focusId) {
    var rows = document.querySelectorAll("#content [data-row]");
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute("data-row") === focusId && rows[i].offsetParent) {
        var btn = rows[i].querySelector(".dw-name") || rows[i];
        if (btn.focus) btn.focus({ preventScroll: true });
        break;
      }
    }
  }
}

function renderAll() {
  renderControls();
  renderCalendar();
  renderLedger();
  renderPersonFilter();
  renderTypeFilter();
  renderFlagFilter();
  renderAlert();
  renderContent();
}

// ---------- Events ----------
$("rangeBtn").addEventListener("click", function (e) {
  e.stopPropagation();
  state.cal.open = !state.cal.open;
  state.cal.pending = null;
  state.cal.month = (state.range ? state.range.to : todayIso()).slice(0, 7);
  renderCalendar();
});
$("calendar").addEventListener("click", function (e) {
  e.stopPropagation();
  var nav = e.target.closest("[data-cal]");
  if (nav) {
    var d = dateOf(state.cal.month + "-01");
    d.setMonth(d.getMonth() + (nav.getAttribute("data-cal") === "next" ? 1 : -1));
    state.cal.month = isoOf(d).slice(0, 7);
    return renderCalendar();
  }
  var preset = e.target.closest("[data-preset]");
  if (preset) return presetRange(preset.getAttribute("data-preset"));
  var day = e.target.closest("[data-day]");
  if (!day) return;
  var iso = day.getAttribute("data-day");
  if (!state.cal.pending) { state.cal.pending = iso; return renderCalendar(); }
  setRange(state.cal.pending, iso); // same day twice (double click) = that day only
});
$("calendar").addEventListener("dblclick", function (e) {
  var day = e.target.closest("[data-day]");
  if (day) { var iso = day.getAttribute("data-day"); setRange(iso, iso); }
});
document.addEventListener("click", function () {
  if (state.cal.open) { state.cal.open = false; state.cal.pending = null; renderCalendar(); }
});
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && state.cal.open) { state.cal.open = false; state.cal.pending = null; renderCalendar(); }
});
// ---------- Sales person search (header) ----------
// Lists everyone with entries in the chosen dates and team; picking one opens that person's page.
var psearch = { items: [], active: -1 };
function searchPeople() {
  var seen = {}, out = [];
  recordsInRange().forEach(function (r) {
    if (seen[r.key]) return;
    seen[r.key] = true;
    out.push({ key: r.key, name: displayName(r.name), team: teamName(r) });
  });
  return out.sort(function (a, b) { return a.name.localeCompare(b.name); });
}
function showPersonList() {
  var q = norm($("personSearch").value);
  psearch.items = searchPeople().filter(function (p) { return !q || norm(p.name).indexOf(q) >= 0; });
  if (psearch.active >= psearch.items.length) psearch.active = psearch.items.length - 1;
  var list = $("personList");
  list.innerHTML = psearch.items.length
    ? psearch.items.map(function (p, i) {
        return '<li role="option" class="dw-psearch__opt' + (i === psearch.active ? " is-active" : "") + '" data-pkey="' + esc(p.key) + '" aria-selected="' + (i === psearch.active) + '">' +
          '<span class="dw-psearch__name">' + esc(p.name) + '</span><span class="dw-psearch__team">' + esc(p.team) + "</span></li>";
      }).join("")
    : '<li class="dw-psearch__none">No sales person found</li>';
  list.hidden = false;
  $("personSearch").setAttribute("aria-expanded", "true");
  var a = list.querySelector(".is-active");
  if (a) a.scrollIntoView({ block: "nearest" });
}
function hidePersonList() {
  $("personList").hidden = true;
  $("personSearch").setAttribute("aria-expanded", "false");
  psearch.active = -1;
}
function pickPerson(key) {
  $("personSearch").value = "";
  hidePersonList();
  $("personSearch").blur();
  openPerson(key);
}
$("personSearch").addEventListener("focus", function () { psearch.active = -1; showPersonList(); });
$("personSearch").addEventListener("click", function (e) { e.stopPropagation(); if ($("personList").hidden) showPersonList(); });
$("personSearch").addEventListener("input", function () { psearch.active = 0; showPersonList(); });
$("personSearch").addEventListener("keydown", function (e) {
  var n = psearch.items.length;
  if (e.key === "ArrowDown") { e.preventDefault(); if ($("personList").hidden) { showPersonList(); return; } if (n) { psearch.active = (psearch.active + 1) % n; showPersonList(); } }
  else if (e.key === "ArrowUp") { e.preventDefault(); if (n) { psearch.active = psearch.active <= 0 ? n - 1 : psearch.active - 1; showPersonList(); } }
  else if (e.key === "Enter") { e.preventDefault(); var p = psearch.items[psearch.active >= 0 ? psearch.active : 0]; if (p && !$("personList").hidden) pickPerson(p.key); }
  else if (e.key === "Escape") { hidePersonList(); $("personSearch").blur(); }
});
$("personList").addEventListener("mousedown", function (e) { e.preventDefault(); }); // keep focus in the box while clicking
$("personList").addEventListener("click", function (e) {
  e.stopPropagation();
  var o = e.target.closest("[data-pkey]");
  if (o) pickPerson(o.getAttribute("data-pkey"));
});
$("personSearch").addEventListener("blur", function () { setTimeout(hidePersonList, 120); });

$("prevRange").addEventListener("click", function () { stepRange(-1); });
$("nextRange").addEventListener("click", function () { stepRange(1); });
$("teamFilter").addEventListener("change", function (e) { state.team = e.target.value; state.open = {}; renderAll(); });
document.querySelector(".dw-mode").addEventListener("click", function (e) {
  var b = e.target.closest("[data-mode]");
  if (!b) return;
  state.mode = b.getAttribute("data-mode");
  renderAll();
});
$("content").addEventListener("click", function (e) {
  if (e.target.closest("[data-back]")) return closePerson();
  var bp = e.target.closest("[data-back-person]");
  if (bp) { e.preventDefault(); return closeDates(); }
  if (e.target.closest(".dw-gocards")) datesFromPerson = true; // the link itself opens #person=NAME&dates
  var g = e.target.closest("[data-goto]");
  if (g) {
    // a date on the home page opens that day's sales person cards
    var iso = g.getAttribute("data-goto");
    setRange(iso, iso);
    if (!state.person && state.view === "home") location.hash = "people";
    return;
  }
  var pb = e.target.closest("[data-person]");
  if (pb) return openPerson(pb.getAttribute("data-person"));
  var s = e.target.closest("[data-sort]");
  if (s) { state.sort = s.getAttribute("data-sort"); renderContent(); return; }
  var row = e.target.closest("[data-row]");
  if (row) {
    var id = row.getAttribute("data-row");
    openPerson(id.slice(id.indexOf("|") + 1)); // row ids are "date|PERSON" or "p|PERSON"
  }
});

// A person's page has its own link (#person=NAME), so Back in the browser returns to the list.
var listScroll = null;
function personDatesFromHash() { return /^#person=.+&dates$/.test(location.hash); }
function viewFromHash() { return /^#people$/.test(location.hash) ? "people" : "home"; }
function personFromHash() {
  var m = /^#person=(.+?)(&dates)?$/.exec(location.hash);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch (_) { return null; }
}
function openPerson(key) {
  listScroll = { y: window.scrollY, boxes: Array.prototype.map.call(document.querySelectorAll("#content .dw-scroll"), function (b) { return [b.scrollTop, b.scrollLeft]; }) };
  location.hash = "person=" + encodeURIComponent(key);
}
// Date cards opened from the person's page in this tab: step back to that entry,
// so "All sales people" afterwards still goes back to the list (not to the date cards).
var datesFromPerson = false;
function closeDates() {
  if (datesFromPerson) history.back();
  else location.replace("#person=" + encodeURIComponent(state.person));
}
function closePerson() {
  if (listScroll) history.back();   // came from the list in this tab: go back to it
  else location.hash = "";
}
window.addEventListener("hashchange", function () {
  var key = personFromHash(), view = key ? state.view : viewFromHash(), dates = personDatesFromHash();
  if (key === state.person && view === state.view && dates === state.personDates) return;
  if (!dates) datesFromPerson = false;
  if (key && key === state.person) { state.personDates = dates; state.cal.open = false; renderAll(); window.scrollTo(0, 0); return; }
  state.personDates = dates;
  var changedPage = view !== state.view && !key;
  state.person = key;
  state.view = view;
  if (changedPage) { state.cal.open = false; renderAll(); window.scrollTo(0, 0); listScroll = null; return; }
  state.cal.open = false;
  renderAll();
  if (key) { window.scrollTo(0, 0); return; }
  // back on the list: return to where it was
  if (listScroll) {
    var saved = listScroll;
    Array.prototype.forEach.call(document.querySelectorAll("#content .dw-scroll"), function (b, i) {
      if (saved.boxes[i]) { b.scrollTop = saved.boxes[i][0]; b.scrollLeft = saved.boxes[i][1]; }
    });
    window.scrollTo(0, saved.y);
  }
  listScroll = null;
});
state.person = personFromHash();
state.personDates = personDatesFromHash();
state.view = viewFromHash();
$("personFilter").addEventListener("change", function (e) { state.personFilter = e.target.value; renderFlagFilter(); renderContent(); });
$("typeFilter").addEventListener("change", function (e) { state.typeFilter = e.target.value; renderFlagFilter(); renderContent(); });
$("flagFilter").addEventListener("change", function (e) { state.flagFilter = e.target.value; renderContent(); });
$("onlyFlagged").addEventListener("change", function (e) { state.onlyFlagged = e.target.checked; renderContent(); });

setInterval(function () { if (document.visibilityState === "visible") load(); }, REFRESH_MINUTES * 60 * 1000);
document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") load(); });

load();