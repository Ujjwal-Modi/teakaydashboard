(function () {
  var f = document.getElementById("f"), err = document.getElementById("err"), go = document.getElementById("go");
  var pw = document.getElementById("pw"), show = document.getElementById("show");
  // Only go back to a page on this site
  var next = new URLSearchParams(location.search).get("next") || "/";
  if (next.charAt(0) !== "/" || next.charAt(1) === "/" || next.charAt(1) === "\\") next = "/";

  // Already signed in? Go straight on.
  fetch("/api/auth/me", { cache: "no-store" }).then(function (r) { if (r.ok) location.replace(next); }).catch(function () {});

  show.addEventListener("click", function () {
    var on = pw.type === "password";
    pw.type = on ? "text" : "password";
    show.textContent = on ? "Hide" : "Show";
  });
  f.addEventListener("submit", function (e) {
    e.preventDefault();
    var id = document.getElementById("id").value.trim();
    if (!id || !pw.value) { err.textContent = "Enter your login ID and password."; err.hidden = false; return; }
    err.hidden = true; go.disabled = true; go.textContent = "Signing in…";
    fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id, password: pw.value }) })
      .then(function (r) { return r.json().catch(function () { return { error: "The server did not answer (" + r.status + ")." }; }).then(function (b) { if (!r.ok) throw new Error(b.error || "Could not sign in."); }); })
      .then(function () { location.replace(next); })
      .catch(function (e2) { err.textContent = e2.message; err.hidden = false; go.disabled = false; go.textContent = "Sign in"; pw.select(); });
  });
})();
