// GET → the Distribution sheet's tabs as JSON, from the Apps Script web app.
// The Apps Script URL stays on the server, so it never shows in the page's code.
const A = require("./_lib/auth");

const API = () => A.env("DISTRIBUTION_API_URL") || "https://script.google.com/macros/s/AKfycbyt3qRO08nYsyRebQ_wYrUgFAVXQWsssC4QWFmvfmRC6z5IYUlcine4uwzHW5YXPmM/exec";

module.exports = A.handler(["GET"], async (req, res) => {
  const u = await A.currentUser(req);
  if (!u) return A.send(res, 401, { error: "Your login has expired. Reload the page to sign in again." });
  if (!u.access.includes("distribution")) return A.send(res, 403, { error: "You don't have access to this dashboard." });
  const base = API();
  const key = A.env("DISTRIBUTION_API_KEY"); // optional: if your Apps Script checks a ?key= parameter
  const url = base + (base.includes("?") ? "&" : "?") + "t=" + Date.now() + (key ? "&key=" + encodeURIComponent(key) : "");
  const r = await fetch(url, { cache: "no-store", redirect: "follow" }).catch(() => null);
  if (!r) return A.send(res, 502, { error: "Could not reach the Apps Script web app. Try again in a minute." });
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch (_) { return A.send(res, 502, { error: "The Apps Script web app did not return data (HTTP " + r.status + "). Check that it is deployed with access set to Anyone." }); }
  A.send(res, r.ok ? 200 : 502, j);
});
