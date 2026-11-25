// GET ?gid=&headers= → one tab of the Production sheet as CSV.
// The sheet ID stays on the server, so it never shows in the page's code.
// Only signed-in users with Production access reach this (checked in middleware.js and again here).
const A = require("./_lib/auth");

const SHEET = () => A.env("PRODUCTION_SHEET_ID") || "1PT632FLEpU6jeNm9JVhLT17XYkRQBESVaZmZnpQa_V8";

module.exports = A.handler(["GET"], async (req, res) => {
  const u = await A.currentUser(req);
  if (!u) return A.send(res, 401, { error: "Your login has expired. Reload the page to sign in again." });
  if (!u.access.includes("production")) return A.send(res, 403, { error: "You don't have access to this dashboard." });
  const q = A.query(req);
  if (!/^\d{1,12}$/.test(q.gid || "")) return A.send(res, 400, { error: "Bad tab id." });
  const headers = /^\d$/.test(q.headers || "") ? q.headers : "1";
  const url = `https://docs.google.com/spreadsheets/d/${SHEET()}/gviz/tq?tqx=out:csv&gid=${q.gid}&headers=${headers}&_=${Date.now()}`;
  const r = await fetch(url, { cache: "no-store" }).catch(() => null);
  if (!r) return A.send(res, 502, { error: "Could not reach Google Sheets. Try again in a minute." });
  const body = await r.text();
  if (!r.ok || body.trim().startsWith("<")) return A.send(res, 502, { error: 'The Production sheet could not be read. Check that it is shared as "Anyone with the link: Viewer".' });
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.end(body);
});
