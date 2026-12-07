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
  minCount: 5               // Search / Meeting / Visit: count below this
};

var DAY_START = 6 * 60;   // timeline starts at 6:00 AM
var DAY_END = 24 * 60;    // timeline ends at midnight

var COLUMNS = [
  ["Sales Person Name", "name"], ["Type", "type"], ["Plan Follow", "plan"],
  ["TC", "tc"], ["PC", "pc"], ["C Box", "cbox"],
  ["Log-in Time", "login"], ["Log-Out Time", "logout"],
  ["First Act time", "first"], ["Last Act Time", "last"],
  ["No. of Search", "search"], ["No. of Meet", "meet"], ["No. of visit", "visit"],
  ["Photo Check", "photo"], ["Name Check", "nameCheck"],
  ["off Beats", "offBeat"], ["Less Beats", "lessBeat"],
  ["Fake TC", "fakeTc"], ["Fake PC", "fakePc"], ["Fake No", "fakeNo"],
  ["Distributor stock not taken?", "stockMissed"],
  ["Remarks", "remarks"]
];
// How each rule is named when flags are counted over several days
var FLAG_GROUP = {
  login: "Late or missing log-in", logout: "Early or missing log-out",
  first: "Late first activity", last: "Early last activity",
  tc: "TC below target", pc: "PC below target", cbox: "C Box below target",
  search: "Searches below target", meet: "Meetings below target", visit: "Visits below target",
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
CHECKS.forEach(function (c) { HEADER_TO_KEY[norm(c[1])] = c[0]; HEADER_TO_KEY[norm(c[1].replace(/\?$/, ""))] = c[0]; });

// ---------- State ----------
var state = {
  days: [],              // one entry per date that has rows: { iso, header, rows, version }
  teamOf: {},            // person key -> team name (from the Staff tab)
  range: null,           // { from: "2026-11-01", to: "2026-11-13" }
  mode: "avg",           // "avg" or "total"
  team: "all",
  view: "team",
  sort: "name",
  open: {},
  person: null,          // person key when a person's own page is open (from the link: #person=NAME)
  query: "",
  typeFilter: "all",
  onlyFlagged: false,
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
  return (((h + 11) % 12) + 1) + ":" + m + " " + (h < 12 ? "AM" : "PM");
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
  var type = norm(r.type);

  if (r.loginM == null) add("login", r.login ? "Log-in not a time: " + r.login : "No log-in time");
  else if (r.loginM > toMinutes(RULES.loginAfter)) add("login", "Logged in " + fmtClock(r.loginM));
  if (r.logoutM == null) add("logout", r.logout ? "Log-out not a time: " + r.logout : "No log-out time");
  else if (r.logoutM < toMinutes(RULES.logoutBefore)) add("logout", "Logged out " + fmtClock(r.logoutM));
  if (r.firstM != null && r.firstM > toMinutes(RULES.firstActAfter)) add("first", "First activity " + fmtClock(r.firstM));
  if (r.lastM != null && r.lastM < toMinutes(RULES.lastActBefore)) add("last", "Last activity " + fmtClock(r.lastM));

  if (/retail/.test(type)) {
    if (r.tcN < RULES.minTC) add("tc", "TC " + r.tcN + " (target " + RULES.minTC + ")");
    if (r.pcN < RULES.minPC) add("pc", "PC " + r.pcN + " (target " + RULES.minPC + ")");
    if (r.cboxN < RULES.minCBox) add("cbox", "C Box " + round2(r.cboxN) + " (target " + RULES.minCBox + ")");
  }
  if (/search/.test(type) && num(r.search) < RULES.minCount) add("search", "Searches " + num(r.search) + " (target " + RULES.minCount + ")");
  if (/meet/.test(type) && num(r.meet) < RULES.minCount) add("meet", "Meetings " + num(r.meet) + " (target " + RULES.minCount + ")");
  if (/visit|distributor/.test(type) && num(r.visit) < RULES.minCount) add("visit", "Visits " + num(r.visit) + " (target " + RULES.minCount + ")");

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
      if (logout != null && login != null && logout < login && !/[ap]m/i.test(rec.logout) && logout < 720) logout += 720;
      rec.key = personKey(rec.name);
      rec.off = isOff(rec.type);
      // what kind of work the day was (averages are taken over the matching days)
      var t = norm(rec.type);
      rec.isRetail = !rec.off && /retail/.test(t);
      rec.isSearch = !rec.off && /search/.test(t);
      rec.isMeet = !rec.off && /meet/.test(t);
      rec.isVisit = !rec.off && /visit|distributor/.test(t);
      rec.planYN = yesNo(rec.plan);
      rec.tcN = num(rec.tc);
      rec.pcN = num(rec.pc);
      rec.cboxN = num(rec.cbox);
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
    d.rows.forEach(function (r) { if (state.team === "all" || teamName(r) === state.team) out.push(r); });
  });
  return out;
}
function applyFilters(recs) {
  var q = norm(state.query);
  return recs.filter(function (r) {
    return (!q || norm(r.name).indexOf(q) >= 0 || norm(r.remarks).indexOf(q) >= 0) &&
      (state.typeFilter === "all" || r.type === state.typeFilter);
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
  return [showNum(p.search, p.searchDays), showNum(p.meet, p.meetDays), showNum(p.visit, p.visitDays)];
}
function aggregate(recs) {
  var map = {};
  var order = [];
  recs.forEach(function (r) {
    var p = map[r.key];
    if (!p) {
      p = map[r.key] = { key: r.key, name: shortName(r.name), team: teamName(r), recs: [], days: 0, work: 0, off: 0,
        tc: 0, pc: 0, cbox: 0, search: 0, meet: 0, visit: 0, retailDays: 0, searchDays: 0, meetDays: 0, visitDays: 0, planYes: 0, planKnown: 0, flags: 0, flaggedDays: 0,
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
    if (r.isMeet) p.meetDays++;
    if (r.isVisit) p.visitDays++;
    p.tc += r.tcN; p.pc += r.pcN; p.cbox += r.cboxN;
    p.search += num(r.search); p.meet += num(r.meet); p.visit += num(r.visit);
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
      (body.staff || []).forEach(function (s) { if (s.team) state.teamOf[personKey(s.name)] = s.team; });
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
function prodBar(v) {
  if (v == null) return '<span class="dw-muted">—</span>';
  var cls = v >= 40 ? "good" : v >= 25 ? "warn" : "bad";
  return '<div class="dw-prod"><div class="dw-prod__bar"><span class="dw-prod__fill dw-prod__fill--' + cls +
    '" style="width:' + Math.min(100, v) + '%"></span></div><span class="dw-num">' + v + "%</span></div>";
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
    prod: function (a, b) { return (b.prod == null ? -1 : b.prod) - (a.prod == null ? -1 : a.prod); },
    flags: function (a, b) { return allFlags(b).length - allFlags(a).length; },
    login: function (a, b) { return (a.loginM == null ? 9999 : a.loginM) - (b.loginM == null ? 9999 : b.loginM); }
  };
  var rows = applyFilters(recs).filter(function (r) { return !state.onlyFlagged || allFlags(r).length; }).sort(SORTS[state.sort] || SORTS.name);
  if (!recs.length) return '<p class="dw-empty">No entries for this day.</p>';
  if (!rows.length) return '<p class="dw-empty">No one matches these filters.</p>';

  var html = '<div class="dw-scroll dw-scroll--team"><table class="dw-team"><thead><tr>' +
    '<th class="dw-sticky-col">' + sortBtn("name", "Sales person") + "</th><th>Type</th>" +
    '<th class="dw-r">' + sortBtn("tc", "TC") + '</th><th class="dw-r">' + sortBtn("pc", "PC") + "</th>" +
    "<th>" + sortBtn("prod", "Productivity") + '</th><th class="dw-r">C Box</th>' +
    "<th>" + sortBtn("login", "Day (6 AM to midnight)") + '</th><th class="dw-r">Search / Meet / Visit</th>' +
    '<th>Beat plan</th><th>Photo</th><th>Shop name</th><th class="dw-remarks-col">Remarks</th></tr></thead><tbody>';
  rows.forEach(function (r) {
    var id = r.iso + "|" + r.key, flags = allFlags(r);
    var counts = [val(r, "search", r.search || "0"), val(r, "meet", r.meet || "0"), val(r, "visit", r.visit || "0")].join(" / ");
    html += '<tr class="dw-row' + (r.off ? " is-off" : "") + (flags.length ? " is-flagged" : "") + '" data-row="' + esc(id) + '">' +
      '<th scope="row" class="dw-sticky-col">' + nameButton(id, r.name) + teamLabel(teamName(r)) +
      (flags.length ? '<span class="dw-flagcount">' + flags.length + " flag" + (flags.length > 1 ? "s" : "") + "</span>" : "") + "</th>" +
      "<td>" + typeTag(r.type) + "</td>" +
      '<td class="dw-r dw-num dw-big">' + val(r, "tc", r.tc || "0") + "</td>" +
      '<td class="dw-r dw-num dw-big">' + val(r, "pc", r.pc || "0") + "</td>" +
      "<td>" + prodBar(r.prod) + "</td>" +
      '<td class="dw-r dw-num">' + val(r, "cbox", r.cbox || "0") + "</td>" +
      "<td>" + dayStrip(r) + "</td>" +
      '<td class="dw-r dw-num">' + counts + "</td>" +
      "<td>" + planMark(r) + "</td>" +
      '<td class="dw-text-cell">' + val(r, "photo") + "</td>" +
      '<td class="dw-text-cell">' + val(r, "nameCheck") + "</td>" +
      '<td class="dw-remarks-col">' + (r.remarks ? '<span class="dw-pre">' + esc(r.remarks) + "</span>" : '<span class="dw-muted">—</span>') + "</td></tr>";
  });
  html += "</tbody></table></div>";

  // phone cards
  html += '<div class="dw-cards">' + rows.map(function (r) {
    var id = r.iso + "|" + r.key, flags = allFlags(r);
    var head = '<div class="dw-card__head">' + nameButton(id, r.name) + typeTag(r.type) +
      (flags.length ? '<span class="dw-card__count">' + flags.length + " flag" + (flags.length > 1 ? "s" : "") + "</span>" : "") + "</div>";
    if (r.off && !flags.length) return '<article class="dw-card is-off" data-row="' + esc(id) + '">' + head + "</article>";
    var stats = statsGrid([
      ["TC", val(r, "tc", r.tc || "0")], ["PC", val(r, "pc", r.pc || "0")], ["Prod.", r.prod == null ? "—" : r.prod + "%"],
      ["C Box", val(r, "cbox", r.cbox || "0")],
      ["S / M / V", [val(r, "search", r.search || "0"), val(r, "meet", r.meet || "0"), val(r, "visit", r.visit || "0")].join("/")]
    ]);
    var checks = '<p class="dw-card__checks"><span><b>Plan</b> ' + planMark(r) + "</span><span><b>Photo</b> " + val(r, "photo") +
      "</span><span><b>Shop</b> " + val(r, "nameCheck") + "</span></p>";
    var remarks = r.remarks ? '<p class="dw-card__remarks dw-pre">' + esc(r.remarks) + "</p>" : "";
    return '<article class="dw-card' + (flags.length ? " is-flagged" : "") + '" data-row="' + esc(id) + '">' + head +
      (flags.length ? flagList(flags) : "") + stats + dayStrip(r) + checks + remarks + "</article>";
  }).join("") + "</div>";
  return html + legend(false);
}
function statsGrid(items) {
  return '<div class="dw-stats">' + items.map(function (it) {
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
function legend(range) {
  return '<p class="dw-legend"><span class="dw-bad">Red</span> breaks a rule ' +
    '<span class="dw-legend__strip"><i class="dw-legend__target"></i> 10 AM to 6 PM <i class="dw-legend__work"></i> logged in <i class="dw-legend__active"></i> first to last activity</span> ' +
    (range ? "TC, PC and C Box averages are per retailing day; search, meet and visit averages per day of that type. " : "") + "Click a name to open that person's page." + "</p>";
}

// ---------- Team view: several days ----------
function sortPeople(people) {
  var avgFirst = function (p, f) { return p.work ? p[f] / p.work : -1; };
  var SORTS = {
    name: function (a, b) { return a.name.localeCompare(b.name); },
    tc: function (a, b) { return state.mode === "avg" ? avgFirst(b, "tc") - avgFirst(a, "tc") : b.tc - a.tc; },
    pc: function (a, b) { return state.mode === "avg" ? avgFirst(b, "pc") - avgFirst(a, "pc") : b.pc - a.pc; },
    prod: function (a, b) { return (b.prod == null ? -1 : b.prod) - (a.prod == null ? -1 : a.prod); },
    flags: function (a, b) { return state.mode === "avg" ? avgFirst(b, "flags") - avgFirst(a, "flags") : b.flags - a.flags; },
    login: function (a, b) { return (a.avg.loginM == null ? 9999 : a.avg.loginM) - (b.avg.loginM == null ? 9999 : b.avg.loginM); }
  };
  return people.sort(SORTS[state.sort] || SORTS.name);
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
  var html = '<div class="dw-scroll dw-scroll--team"><table class="dw-team"><thead><tr>' +
    '<th class="dw-sticky-col">' + sortBtn("name", "Sales person") + "</th>" +
    '<th class="dw-r">Worked<span class="dw-th-sub">of ' + nDays + " day" + (nDays === 1 ? "" : "s") + " with data</span></th>" +
    '<th class="dw-r">' + sortBtn("tc", "TC") + '<span class="dw-th-sub">' + wr + "</span></th>" +
    '<th class="dw-r">' + sortBtn("pc", "PC") + '<span class="dw-th-sub">' + wr + "</span></th>" +
    "<th>" + sortBtn("prod", "Productivity") + "</th>" +
    '<th class="dw-r">C Box<span class="dw-th-sub">' + wr + "</span></th>" +
    "<th>" + sortBtn("login", "Average day (6 AM to midnight)") + "</th>" +
    '<th class="dw-r">Search / Meet / Visit<span class="dw-th-sub">' + w + "</span></th>" +
    '<th class="dw-r">Beat plan followed</th></tr></thead><tbody>';
  people.forEach(function (p) {
    var id = "p|" + p.key;
    var flagsNum = state.mode === "avg" ? (p.work ? round1(p.flags / p.work) + " flags / day" : "—") : p.flags + " flag" + (p.flags > 1 ? "s" : "");
    html += '<tr class="dw-row' + (!p.work ? " is-off" : "") + (p.flags ? " is-flagged" : "") + '" data-row="' + esc(id) + '">' +
      '<th scope="row" class="dw-sticky-col">' + nameButton(id, p.name) + teamLabel(p.team) +
      (p.flags ? '<span class="dw-flagcount">' + flagsNum + "</span>" : "") + "</th>" +
      '<td class="dw-r dw-num">' + p.work + " of " + nDays + '<span class="dw-th-sub">' + (p.off ? p.off + " absent / leave" : "") + "</span></td>" +
      '<td class="dw-r dw-num dw-big">' + showNum(p.tc, p.retailDays) + "</td>" +
      '<td class="dw-r dw-num dw-big">' + showNum(p.pc, p.retailDays) + "</td>" +
      "<td>" + prodBar(p.prod) + "</td>" +
      '<td class="dw-r dw-num">' + showNum(p.cbox, p.retailDays) + "</td>" +
      "<td>" + avgStrip(p) + "</td>" +
      '<td class="dw-r dw-num">' + smv(p).join(" / ") + "</td>" +
      '<td class="dw-r dw-num">' + (p.planKnown ? p.planYes + " of " + p.planKnown : "—") + "</td></tr>";
  });
  html += "</tbody></table></div>";

  html += '<div class="dw-cards">' + people.map(function (p) {
    var id = "p|" + p.key;
    var head = '<div class="dw-card__head">' + nameButton(id, p.name) + teamLabel(p.team) +
      (p.flags ? '<span class="dw-card__count">' + (state.mode === "avg" ? round1(p.flags / (p.work || 1)) + " flags / day" : p.flags + " flag" + (p.flags > 1 ? "s" : "")) + "</span>" : "") + "</div>";
    var days = '<p class="dw-card__checks"><span><b>Worked</b> ' + p.work + " of " + nDays + " day" + (nDays === 1 ? "" : "s") + "</span>" +
      (p.retailDays ? "<span><b>Retailing</b> " + p.retailDays + "</span>" : "") +
      (p.off ? "<span><b>Absent / leave</b> " + p.off + "</span>" : "") +
      "<span><b>Plan</b> " + (p.planKnown ? p.planYes + " of " + p.planKnown : "—") + "</span></p>";
    if (!p.work) return '<article class="dw-card is-off" data-row="' + esc(id) + '">' + head + days + "</article>";
    var stats = statsGrid([
      ["TC", showNum(p.tc, p.retailDays)], ["PC", showNum(p.pc, p.retailDays)], ["Prod.", p.prod == null ? "—" : p.prod + "%"],
      ["C Box", showNum(p.cbox, p.retailDays)], ["S / M / V", smv(p).join("/")]
    ]);
    return '<article class="dw-card' + (p.flags ? " is-flagged" : "") + '" data-row="' + esc(id) + '">' + head +
      (p.flags ? groupList(p) : "") + stats + avgStrip(p) + days + "</article>";
  }).join("") + "</div>";
  return html + legend(true);
}

// ---------- One person's page (opened by clicking a name) ----------
function personView(key) {
  // all of this person's rows in the selected dates (the team filter doesn't hide their own page)
  var recs = [];
  daysInRange().forEach(function (d) { d.rows.forEach(function (r) { if (r.key === key) recs.push(r); }); });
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
       tile("Productivity", p.prod == null ? "—" : p.prod + "%"), tile("C Box", val(recs[0], "cbox", recs[0].cbox || "0")),
       tile("Search / Meet / Visit", [val(recs[0], "search", recs[0].search || "0"), val(recs[0], "meet", recs[0].meet || "0"), val(recs[0], "visit", recs[0].visit || "0")].join(" / ")),
       tile("Beat plan", planMark(recs[0])),
       tile("Log-in", recs[0].loginM != null ? fmtClock(recs[0].loginM) : "—", "", recs[0].bad.login ? "dw-bad" : ""),
       tile("Log-out", recs[0].logoutM != null ? fmtClock(recs[0].logoutM) : "—", "", recs[0].bad.logout ? "dw-bad" : ""),
       tile("Active time", fmtDur(recs[0].activeMin), "first to last activity"),
       tile("Red flags", p.flags, "", p.flags ? "dw-bad" : "dw-okv")]
    : [tile("Worked", p.work + " of " + nDays, "days with data" + (p.off ? " · " + p.off + " absent / leave" : "")),
       tile("TC", showNum(p.tc, p.retailDays), wr), tile("PC", showNum(p.pc, p.retailDays), wr),
       tile("Productivity", p.prod == null ? "—" : p.prod + "%"), tile("C Box", showNum(p.cbox, p.retailDays), wr),
       tile("Search / Meet / Visit", smv(p).join(" / "), w),
       tile("Beat plan followed", p.planKnown ? p.planYes + " of " + p.planKnown : "—", "days"),
       tile("Avg log-in", p.avg.loginM != null ? fmtClock(p.avg.loginM) : "—", "", lateIn ? "dw-bad" : ""),
       tile("Avg log-out", p.avg.logoutM != null ? fmtClock(p.avg.logoutM) : "—", "", earlyOut ? "dw-bad" : ""),
       tile("Avg active time", fmtDur(p.avg.activeMin), "first to last activity"),
       tile("Red flags", avg ? (p.work ? round1(p.flags / p.work) : "—") : p.flags, avg ? "per working day · " + p.flags + " in all" : "on " + p.flaggedDays + " day" + (p.flaggedDays === 1 ? "" : "s"), p.flags ? "dw-bad" : "dw-okv")];
  var html = head + '<dl class="dw-ptiles">' + tiles.join("") + "</dl>";

  if (p.flags) html += '<section class="dw-panel"><h2 class="dw-h2">Red flags</h2><p class="dw-sub">' + (single ? "On this day." : "How often each rule was broken in these dates.") + "</p>" +
    (single ? flagList(allFlags(recs[0])) : groupList(p)) + "</section>";

  html += '<section class="dw-panel"><h2 class="dw-h2">' + (single ? "The day" : "Average day") + '</h2><p class="dw-sub">6 AM to midnight. ' +
    (single ? "" : "Averaged over " + p.work + " working day" + (p.work === 1 ? "" : "s") + ".") + "</p>" +
    '<div class="dw-pstrip">' + (single ? dayStrip(recs[0]) : avgStrip(p)) + "</div>" + legend(false).replace(" Click a name to open that person's page.", "") + "</section>";

  if (single) {
    html += '<section class="dw-panel"><h2 class="dw-h2">Every column</h2><p class="dw-sub">As entered in the sheet for ' + esc(rangeLabel(state.range)) + ".</p>" + detailPanel(recs[0]) + "</section>";
    return html;
  }
  var rows = recs.slice().sort(function (a, b) { return a.iso < b.iso ? 1 : -1; }).map(function (r) {
    var fl = allFlags(r);
    return '<tr class="' + (r.off ? "is-off" : "") + (fl.length ? " is-flagged" : "") + '">' +
      '<th scope="row" class="dw-sticky-col"><button type="button" class="dw-goto" data-goto="' + r.iso + '" title="Open this day">' + WEEKDAYS[dateOf(r.iso).getDay()] + ", " + shortDate(r.iso) + "</button>" +
      (fl.length ? '<span class="dw-flagcount">' + fl.length + " flag" + (fl.length > 1 ? "s" : "") + "</span>" : "") + "</th>" +
      "<td>" + typeTag(r.type) + "</td>" +
      '<td class="dw-r dw-num dw-big">' + val(r, "tc", r.tc || "0") + "</td>" +
      '<td class="dw-r dw-num dw-big">' + val(r, "pc", r.pc || "0") + "</td>" +
      "<td>" + prodBar(r.prod) + "</td>" +
      '<td class="dw-r dw-num">' + val(r, "cbox", r.cbox || "0") + "</td>" +
      "<td>" + dayStrip(r) + "</td>" +
      '<td class="dw-r dw-num">' + [val(r, "search", r.search || "0"), val(r, "meet", r.meet || "0"), val(r, "visit", r.visit || "0")].join(" / ") + "</td>" +
      "<td>" + planMark(r) + "</td>" +
      '<td class="dw-text-cell">' + val(r, "photo") + "</td>" +
      '<td class="dw-text-cell">' + val(r, "nameCheck") + "</td>" +
      '<td class="dw-remarks-col">' + (r.remarks ? '<span class="dw-pre">' + esc(r.remarks) + "</span>" : '<span class="dw-muted">—</span>') + "</td></tr>";
  }).join("");
  html += '<section class="dw-panel"><h2 class="dw-h2">Day by day</h2><p class="dw-sub">Newest first. Click a date to see every column for that day.</p>' +
    '<div class="dw-scroll"><table class="dw-team dw-pdays"><thead><tr><th class="dw-sticky-col">Date</th><th>Type</th><th class="dw-r">TC</th><th class="dw-r">PC</th>' +
    '<th>Productivity</th><th class="dw-r">C Box</th><th>Day (6 AM to midnight)</th><th class="dw-r">Search / Meet / Visit</th><th>Beat plan</th><th>Photo</th><th>Shop name</th>' +
    '<th class="dw-remarks-col">Remarks</th></tr></thead><tbody>' + rows + "</tbody></table></div></section>";
  return html;
}

// ---------- Summary view (each person + calls by day, for the selected dates) ----------
function summaryView(recs) {
  var people = aggregate(recs).sort(function (a, b) { return b.flags - a.flags || b.tc - a.tc; });
  if (!recs.length) return '<p class="dw-empty">No entries in these dates.</p>';
  var label = rangeLabel(state.range), w = modeWord(), wr = modeWordRetail(), nDays = dayCount(recs);
  var peopleRows = people.map(function (p) {
    var flagsNum = state.mode === "avg" ? (p.work ? round1(p.flags / p.work) : "—") : p.flags;
    return '<tr><th scope="row" class="dw-sticky-col dw-name-plain"><button type="button" class="dw-goto" data-person="' + esc(p.key) + '">' + esc(displayName(p.name)) + "</button>" + teamLabel(p.team) + "</th>" +
      '<td class="dw-r dw-num">' + p.work + " of " + nDays + "</td>" +
      '<td class="dw-r dw-num">' + p.off + "</td>" +
      '<td class="dw-r dw-num' + (p.flags ? " dw-bad" : "") + '">' + flagsNum + "</td>" +
      '<td class="dw-r dw-num">' + (p.work ? p.flaggedDays + " of " + p.work : "—") + "</td>" +
      '<td class="dw-r dw-num">' + (p.retailDays || "—") + "</td>" +
      '<td class="dw-r dw-num dw-big">' + showNum(p.tc, p.retailDays) + "</td>" +
      '<td class="dw-r dw-num dw-big">' + showNum(p.pc, p.retailDays) + "</td>" +
      "<td>" + prodBar(p.prod) + "</td>" +
      '<td class="dw-r dw-num">' + showNum(p.cbox, p.retailDays) + "</td>" +
      '<td class="dw-r dw-num">' + (p.planKnown ? p.planYes + " of " + p.planKnown : "—") + "</td>" +
      '<td class="dw-r dw-num">' + fmtDur(p.avg.activeMin) + "</td></tr>";
  }).join("");

  // calls by day within the range
  var byDay = {};
  recs.forEach(function (r) {
    var d = byDay[r.iso] || (byDay[r.iso] = { tc: 0, pc: 0, work: 0, retail: 0, total: 0 });
    d.total++;
    if (!r.off) { d.work++; d.tc += r.tcN; d.pc += r.pcN; }
    if (r.isRetail) d.retail++;
  });
  var isos = Object.keys(byDay).sort();
  var values = isos.map(function (iso) {
    var d = byDay[iso];
    var tc = state.mode === "avg" ? (d.retail ? d.tc / d.retail : 0) : d.tc;
    var pc = state.mode === "avg" ? (d.retail ? d.pc / d.retail : 0) : d.pc;
    return { iso: iso, tc: tc, pc: pc, d: d };
  });
  var maxTc = Math.max.apply(null, [1].concat(values.map(function (v) { return v.tc; })));
  var dayRows = values.map(function (v) {
    return '<li class="dw-days__row"><button type="button" class="dw-goto dw-days__label" data-goto="' + v.iso + '">' + shortDate(v.iso) + "</button>" +
      '<span class="dw-days__bar"><span class="dw-days__tc" style="width:' + (v.tc / maxTc) * 100 + '%">' +
      '<span class="dw-days__pc" style="width:' + (v.tc ? (v.pc / v.tc) * 100 : 0) + '%"></span></span></span>' +
      '<span class="dw-days__nums dw-num">' + round1(v.tc) + " TC, " + round1(v.pc) + " PC" + (v.d.tc ? ", " + pct(v.d.pc, v.d.tc) + "%" : "") + "</span>" +
      '<span class="dw-days__team dw-num">' + v.d.retail + " retailing, " + v.d.work + " of " + v.d.total + " working</span></li>";
  }).join("");

  return '<div class="dw-trend">' +
    '<section class="dw-panel"><h2 class="dw-h2">Team performance · ' + esc(label) + "</h2>" +
    '<p class="dw-sub">' + (state.mode === "avg" ? "TC, PC and C Box are averages per retailing day. Red flags are per working day." : "TC, PC, C Box and red flags are totals for these dates.") +
    " Absent, leave and holiday days are left out.</p>" +
    '<div class="dw-scroll"><table class="dw-team dw-people"><thead><tr>' +
    '<th class="dw-sticky-col">Sales person</th>' +
    '<th class="dw-r">Worked<span class="dw-th-sub">of ' + nDays + " day" + (nDays === 1 ? "" : "s") + ' with data</span></th>' +
    '<th class="dw-r">Absent / leave</th><th class="dw-r">Red flags<span class="dw-th-sub">' + w + '</span></th><th class="dw-r">Days with flags</th>' +
    '<th class="dw-r">Retailing days</th>' +
    '<th class="dw-r">TC<span class="dw-th-sub">' + wr + '</span></th><th class="dw-r">PC<span class="dw-th-sub">' + wr + "</span></th>" +
    '<th>Productivity</th><th class="dw-r">C Box<span class="dw-th-sub">' + wr + '</span></th><th class="dw-r">Beat plan followed</th>' +
    '<th class="dw-r">Avg active time</th></tr></thead><tbody>' + peopleRows + "</tbody></table></div></section>" +
    '<section class="dw-panel"><h2 class="dw-h2">Calls by day · ' + esc(label) + "</h2>" +
    '<p class="dw-sub">' + (state.mode === "avg" ? "Average calls per person retailing that day." : "Team total calls each day.") +
    " The longest bar is the highest day in these dates. Tap a date to open that day.</p>" +
    '<p class="dw-days__key"><span><i class="dw-key dw-key--pc"></i>Productive calls (PC)</span>' +
    '<span><i class="dw-key dw-key--tc"></i>Other calls (TC without an order)</span>' +
    '<span><i class="dw-key dw-key--track"></i>Below the highest day</span></p>' +
    '<ul class="dw-days">' + dayRows + "</ul></section></div>";
}

// ---------- Full sheet view ----------
function sheetView(recs) {
  if (!recs.length) return '<p class="dw-empty">No entries in these dates.</p>';
  var day = state.days.filter(function (d) { return d.iso === recs[0].iso; })[0];
  var header = day ? day.header : [];
  var width = Math.max.apply(null, [header.length].concat(recs.map(function (r) { return r._raw.length; })));
  var html = '<div class="dw-scroll"><table class="dw-sheet"><thead><tr>';
  for (var i = 0; i < width; i++) html += "<th" + (i === 1 ? ' class="dw-sticky-col"' : "") + ">" + esc(header[i] || "") + "</th>";
  html += "</tr></thead><tbody>";
  recs.forEach(function (r) {
    html += "<tr>";
    for (var i = 0; i < width; i++) {
      var k = HEADER_TO_KEY[norm(header[i])];
      var v = r._raw[i] == null ? "" : r._raw[i];
      if (k === "name") v = shortName(v);
      var cls = [];
      if (i === 1) cls.push("dw-sticky-col");
      if (k && r.bad[k]) cls.push("dw-cell--bad");
      html += '<td class="' + cls.join(" ") + '"><span class="dw-pre">' + esc(v) + "</span></td>";
    }
    html += "</tr>";
  });
  return html + "</tbody></table></div>";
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
    ? [["Present", work, ""], ["Absent / leave / holiday", off, ""]]
    : avg
      ? [["Days with data", nDays, ""], ["Present per day", perDay(work), ""], ["Absent / leave per day", perDay(off), ""]]
      : [["Days with data", nDays, ""], ["Present (person-days)", work, ""], ["Absent / leave (person-days)", off, ""]];
  var items = [["Sales people", nPeople, ""]].concat(attendance).concat([
    [avg ? "Avg TC per retailing day" : "Total calls (TC)", avg ? perRetail(tc) : tc, ""],
    [avg ? "Avg PC per retailing day" : "Productive calls (PC)", avg ? perRetail(pc) : pc, ""],
    ["Productivity", pct(pc, tc) == null ? "—" : pct(pc, tc) + "%", ""],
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

function renderTypeFilter() {
  var types = {};
  recordsInRange().forEach(function (r) { if (r.type) types[r.type] = true; });
  var list = Object.keys(types).sort();
  if (state.typeFilter !== "all" && list.indexOf(state.typeFilter) < 0) state.typeFilter = "all";
  $("typeFilter").innerHTML = '<option value="all">All types</option>' + list.map(function (t) {
    return '<option value="' + esc(t) + '"' + (t === state.typeFilter ? " selected" : "") + ">" + esc(t) + "</option>";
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
  document.querySelectorAll(".dw-view").forEach(function (b) {
    var on = b.getAttribute("data-view") === state.view;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-selected", on);
  });
  $("filters").hidden = state.view !== "team";
  document.querySelector(".dw-toolbar").hidden = !!state.person;
  var html;
  if (state.person && state.days.length) html = personView(state.person);
  else if (!state.days.length) html = state.error ? "" : (state.loading ? '<p class="dw-empty">Loading the sheet…</p>' : '<p class="dw-empty">No entries in the sheet yet.</p>');
  else {
    var recs = recordsInRange();
    if (state.view === "summary") html = summaryView(recs);
    else if (state.view === "sheet") html = sheetView(recs);
    else html = isSingleDay() ? teamDayView(recs) : teamRangeView(recs);
  }
  // Redrawing replaces the table's scroll box, which would jump back to the top.
  // Keep the scroll position (box and page) when only a row was opened, sorted or filtered, or the data refreshed.
  var key = (state.person ? "person:" + state.person : state.view) + "|" + (state.range ? state.range.from + "|" + state.range.to : "");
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
  renderTypeFilter();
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
$("prevRange").addEventListener("click", function () { stepRange(-1); });
$("nextRange").addEventListener("click", function () { stepRange(1); });
$("teamFilter").addEventListener("change", function (e) { state.team = e.target.value; state.open = {}; renderAll(); });
document.querySelector(".dw-mode").addEventListener("click", function (e) {
  var b = e.target.closest("[data-mode]");
  if (!b) return;
  state.mode = b.getAttribute("data-mode");
  renderAll();
});
document.querySelector(".dw-views").addEventListener("click", function (e) {
  var b = e.target.closest("[data-view]");
  if (!b) return;
  state.view = b.getAttribute("data-view");
  renderContent();
});
$("content").addEventListener("click", function (e) {
  if (e.target.closest("[data-back]")) return closePerson();
  var g = e.target.closest("[data-goto]");
  if (g) { var iso = g.getAttribute("data-goto"); state.view = "team"; return setRange(iso, iso); }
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
function personFromHash() {
  var m = /^#person=(.+)$/.exec(location.hash);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch (_) { return null; }
}
function openPerson(key) {
  listScroll = { y: window.scrollY, boxes: Array.prototype.map.call(document.querySelectorAll("#content .dw-scroll"), function (b) { return [b.scrollTop, b.scrollLeft]; }) };
  location.hash = "person=" + encodeURIComponent(key);
}
function closePerson() {
  if (listScroll) history.back();   // came from the list in this tab: go back to it
  else location.hash = "";
}
window.addEventListener("hashchange", function () {
  var key = personFromHash();
  if (key === state.person) return;
  state.person = key;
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
$("search").addEventListener("input", function (e) { state.query = e.target.value; renderContent(); });
$("typeFilter").addEventListener("change", function (e) { state.typeFilter = e.target.value; renderContent(); });
$("onlyFlagged").addEventListener("change", function (e) { state.onlyFlagged = e.target.checked; renderContent(); });

setInterval(function () { if (document.visibilityState === "visible") load(); }, REFRESH_MINUTES * 60 * 1000);
document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") load(); });

load();