(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var NAMES = { production: "Production Dashboard", distribution: "Distribution Dashboard", daily: "Daily Work Check", targets: "Sales Target Dashboard", admin: "Admin panel" };

  var denied = new URLSearchParams(location.search).get("denied");
  if (denied) { $("denied").textContent = "You don't have access to " + (NAMES[denied] || "that page") + ". Ask the administrator if you need it."; $("denied").hidden = false; history.replaceState(null, "", "/"); }

  fetch("/api/auth/me", { cache: "no-store" })
    .then(function (r) { if (r.status === 401) { location.replace("/login"); throw 0; } return r.json(); })
    .then(function (me) {
      $("hello").textContent = "Signed in as " + me.name + (me.name !== me.id ? " (" + me.id + ")" : "");
      $("pwBtn").hidden = !!me.root;
      var html = me.dashboards.map(function (d) {
        return '<a class="card" href="' + d.path + '"><h2>' + esc(d.name) + '</h2><p>' + esc(d.desc) + '</p><span class="go">Open →</span></a>';
      }).join("");
      if (me.admin) html += '<a class="card admin" href="/admin/"><h2>Admin panel</h2><p>Create users, set passwords and choose which dashboards each user can open.</p><span class="go">Manage users →</span></a>';
      $("cards").innerHTML = html || '<div class="empty">No dashboards are given to your login yet. Ask the administrator.</div>';
    })
    .catch(function (e) { if (e !== 0) $("cards").innerHTML = '<div class="empty">Could not load your dashboards. Reload the page.</div>'; });

  // change password
  var dlg = $("pwDlg");
  $("pwBtn").addEventListener("click", function () { $("pwForm").reset(); $("pwErr").hidden = true; $("pwOk").hidden = true; dlg.showModal(); });
  $("pwCancel").addEventListener("click", function () { dlg.close(); });
  $("pwForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("pwErr"); err.hidden = true; $("pwOk").hidden = true;
    if ($("pwNew").value !== $("pwNew2").value) { err.textContent = "The two new passwords are not the same."; err.hidden = false; return; }
    $("pwSave").disabled = true;
    fetch("/api/auth/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current: $("pwCur").value, password: $("pwNew").value }) })
      .then(function (r) { return r.json().then(function (b) { if (!r.ok) throw new Error(b.error || "Could not change the password."); }); })
      .then(function () { $("pwForm").reset(); $("pwOk").hidden = false; })
      .catch(function (e2) { err.textContent = e2.message; err.hidden = false; })
      .then(function () { $("pwSave").disabled = false; });
  });
})();
