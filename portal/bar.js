// Thin bar at the top of each dashboard: back to the dashboard list, switch dashboard, log out.
// Also sends the user to the login page when their session ends.
(function () {
  if (window.__tkBar) return;
  window.__tkBar = true;

  var css =
    ".tkp-bar{all:initial;display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap;box-sizing:border-box;width:100%;min-height:38px;padding:5px 14px;" +
    "background:#302e2e;color:#fff;font:500 13px/1.3 'Work Sans',system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;position:relative;z-index:40}" +
    ".tkp-bar *{box-sizing:border-box;font:inherit}" +
    ".tkp-bar a{color:#fff;text-decoration:none;padding:4px 10px;border-radius:999px;white-space:nowrap}" +
    ".tkp-bar a:hover{background:rgba(255,255,255,.14)}" +
    ".tkp-bar a.tkp-on{background:#bf0006;font-weight:600}" +
    ".tkp-bar .tkp-home{font-weight:700;letter-spacing:.02em}" +
    ".tkp-bar .tkp-sep{flex:1}" +
    ".tkp-bar .tkp-who{color:#d9cfcf;white-space:nowrap}" +
    ".tkp-bar .tkp-out{border:1px solid rgba(255,255,255,.35)}" +
    ".tkp-bar a:focus-visible{outline:2px solid #fff;outline-offset:1px}" +
    "@media (max-width:640px){.tkp-bar .tkp-who{display:none}.tkp-bar .tkp-links{order:5;width:100%;display:flex;gap:4px;overflow-x:auto}}";
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  var bar = document.createElement("nav");
  bar.className = "tkp-bar";
  bar.setAttribute("aria-label", "Teakay dashboards");
  document.body.insertBefore(bar, document.body.firstChild);

  function el(tag, cls, text, href) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    if (href) e.href = href;
    return e;
  }
  function draw(me) {
    bar.replaceChildren();
    bar.append(el("a", "tkp-home", "← Teakay Dashboards", "/"));
    var links = el("span", "tkp-links");
    var SHORT = { production: "Production", distribution: "Distribution", daily: "Sales Team Report", targets: "Sales Targets" };
    (me ? me.dashboards : []).forEach(function (d) {
      var a = el("a", location.pathname.indexOf(d.path) === 0 ? "tkp-on" : "", SHORT[d.key] || d.name, d.path);
      links.append(a);
    });
    if (me && me.admin) links.append(el("a", "", "Admin", "/admin/"));
    bar.append(links, el("span", "tkp-sep"));
    if (me) bar.append(el("span", "tkp-who", me.name));
    bar.append(el("a", "tkp-out", "Log out", "/api/auth/logout"));
  }
  draw(null);

  function check() {
    fetch("/api/auth/me", { cache: "no-store" })
      .then(function (r) {
        if (r.status === 401) { location.replace("/login?next=" + encodeURIComponent(location.pathname + location.search + location.hash)); return null; }
        return r.ok ? r.json() : null;
      })
      .then(function (me) {
        if (!me) return;
        draw(me);
        // access taken away while the page is open
        var here = me.dashboards.some(function (d) { return location.pathname.indexOf(d.path) === 0; });
        if (!here && location.pathname !== "/") location.replace("/");
      })
      .catch(function () {});
  }
  check();
  setInterval(function () { if (!document.hidden) check(); }, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
})();