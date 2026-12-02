(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var SHORT = { production: "Production", distribution: "Distribution", daily: "Daily Work", targets: "Targets" };
  var S = { me: "", root: null, users: [], dashboards: [], editing: null };

  function api(method, url, body) {
    return fetch(url, { method: method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        if (r.status === 401) { location.replace("/login?next=/admin/"); throw new Error("Signed out"); }
        return r.json().catch(function () { return {}; }).then(function (b) { if (!r.ok) throw new Error(b.error || "Request failed (" + r.status + ")."); return b; });
      });
  }
  function flash(text, bad) {
    $("ok").hidden = true; $("err").hidden = true;
    var el = bad ? $("err") : $("ok");
    el.textContent = text; el.hidden = false;
    clearTimeout(flash.t); if (!bad) flash.t = setTimeout(function () { el.hidden = true; }, 4000);
  }
  var when = function (iso) { return iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Never"; };
  var tick = function (on) { return '<span class="tick ' + (on ? "yes" : "no") + '" aria-label="' + (on ? "Yes" : "No") + '">' + (on ? "✓" : "–") + "</span>"; };

  function load() {
    return api("GET", "/api/admin/users").then(function (b) {
      S.me = b.me; S.root = b.root; S.users = b.users; S.dashboards = b.dashboards;
      $("headRow").innerHTML = "<th>User</th>" + S.dashboards.map(function (d) { return '<th class="c">' + esc(SHORT[d.key] || d.name) + "</th>"; }).join("") + '<th class="c">Admin</th><th class="hide-sm">Last sign-in</th><th></th>';
      $("fAccess").innerHTML = "<legend>Dashboards this user can open</legend>" + S.dashboards.map(function (d) {
        return '<label><input type="checkbox" name="acc" value="' + d.key + '"><span>' + esc(d.name) + "<small>" + esc(d.desc) + "</small></span></label>";
      }).join("");
      draw();
    }).catch(function (e) { flash(e.message, true); $("rows").innerHTML = ""; });
  }

  function draw() {
    var q = $("q").value.trim().toLowerCase();
    var list = S.users.filter(function (u) { return !q || u.id.indexOf(q) >= 0 || (u.name || "").toLowerCase().indexOf(q) >= 0; });
    $("count").textContent = "(" + S.users.length + ")";
    var cols = S.dashboards.length + 4;
    var rows = "";
    if (S.root && (!q || S.root.id.indexOf(q) >= 0)) {
      rows += "<tr><td><span class='uid'>" + esc(S.root.id) + "</span><span class='tag root'>Built-in</span><span class='uname'>Set in Vercel settings, can't be changed here</span></td>" +
        S.dashboards.map(function () { return '<td class="c">' + tick(true) + "</td>"; }).join("") + '<td class="c">' + tick(true) + '</td><td class="hide-sm muted">—</td><td></td></tr>';
    }
    rows += list.map(function (u) {
      var self = u.id === S.me;
      return "<tr class='" + (u.active ? "" : "off") + "'><td><span class='uid'>" + esc(u.id) + "</span>" + (u.active ? "" : "<span class='tag off'>Off</span>") + (self ? "<span class='tag'>You</span>" : "") +
        "<span class='uname'>" + esc(u.name) + "</span></td>" +
        S.dashboards.map(function (d) { return '<td class="c">' + tick(u.access.indexOf(d.key) >= 0) + "</td>"; }).join("") +
        '<td class="c">' + tick(u.admin) + '</td><td class="hide-sm muted nowrap">' + esc(when(u.lastLogin)) + "</td>" +
        '<td><div class="actions">' +
        '<button class="btn ghost small" data-act="edit" data-id="' + esc(u.id) + '">Edit</button>' +
        (self ? "" : '<button class="btn ghost small" data-act="toggle" data-id="' + esc(u.id) + '">' + (u.active ? "Switch off" : "Switch on") + "</button>" +
          '<button class="btn small" data-act="delete" data-id="' + esc(u.id) + '">Delete</button>') +
        "</div></td></tr>";
    }).join("");
    if (!S.users.length) rows += '<tr><td colspan="' + cols + '" class="muted">No users yet. Click “+ Add user” to create the first one.</td></tr>';
    else if (!list.length) rows += '<tr><td colspan="' + cols + '" class="muted">No user matches “' + esc(q) + "”.</td></tr>";
    $("rows").innerHTML = rows;
  }

  function genPw() {
    var chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var a = new Uint32Array(10); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (n) { return chars[n % chars.length]; }).join("");
  }

  function openForm(u) {
    S.editing = u || null;
    $("form").reset(); $("fErr").hidden = true;
    $("dlgTitle").textContent = u ? "Edit " + u.id : "Add user";
    $("fId").value = u ? u.id : ""; $("fId").disabled = !!u; $("idHint").hidden = !!u;
    $("fName").value = u ? u.name : "";
    $("pwLabel").textContent = u ? "New password (leave empty to keep the current one)" : "Password";
    $("fPw").value = u ? "" : genPw();
    document.querySelectorAll('#fAccess input[name="acc"]').forEach(function (c) { c.checked = u ? u.access.indexOf(c.value) >= 0 : false; });
    $("fAdmin").checked = u ? u.admin : false;
    $("fActive").checked = u ? u.active : true;
    var self = u && u.id === S.me;
    $("fAdmin").disabled = !!self; $("fActive").disabled = !!self;
    $("dlg").showModal();
    (u ? $("fName") : $("fId")).focus();
  }

  $("form").addEventListener("submit", function (e) {
    e.preventDefault();
    var u = S.editing, pw = $("fPw").value;
    var body = {
      name: $("fName").value.trim(),
      access: Array.prototype.filter.call(document.querySelectorAll('#fAccess input[name="acc"]'), function (c) { return c.checked; }).map(function (c) { return c.value; }),
      admin: $("fAdmin").checked, active: $("fActive").checked,
    };
    if (pw) body.password = pw;
    if (!u) body.id = $("fId").value.trim().toLowerCase();
    $("save").disabled = true; $("fErr").hidden = true;
    (u ? api("PATCH", "/api/admin/users?id=" + encodeURIComponent(u.id), body) : api("POST", "/api/admin/users", body))
      .then(function () {
        $("dlg").close();
        var who = u ? u.id : body.id;
        flash(u ? "Saved " + who + "." + (pw ? " New password: " + pw + " — share it with them." : "") : "Created " + who + ". Password: " + pw + " — share it with them.");
        return load();
      })
      .catch(function (e2) { $("fErr").textContent = e2.message; $("fErr").hidden = false; })
      .then(function () { $("save").disabled = false; });
  });
  $("cancel").addEventListener("click", function () { $("dlg").close(); });
  $("genPw").addEventListener("click", function () { $("fPw").value = genPw(); $("fPw").select(); });
  $("addBtn").addEventListener("click", function () { openForm(null); });
  $("q").addEventListener("input", draw);

  $("rows").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-act]");
    if (!b) return;
    var u = S.users.filter(function (x) { return x.id === b.dataset.id; })[0];
    if (!u) return;
    if (b.dataset.act === "edit") return openForm(u);
    if (b.dataset.act === "toggle") {
      b.disabled = true;
      api("PATCH", "/api/admin/users?id=" + encodeURIComponent(u.id), { active: !u.active })
        .then(function () { flash(u.id + (u.active ? " is switched off and signed out." : " can sign in again.")); return load(); })
        .catch(function (e2) { flash(e2.message, true); b.disabled = false; });
    }
    if (b.dataset.act === "delete") {
      if (!confirm("Delete " + u.id + " (" + u.name + ")? This can't be undone.")) return;
      b.disabled = true;
      api("DELETE", "/api/admin/users?id=" + encodeURIComponent(u.id))
        .then(function () { flash("Deleted " + u.id + "."); return load(); })
        .catch(function (e2) { flash(e2.message, true); b.disabled = false; });
    }
  });

  load();
})();
