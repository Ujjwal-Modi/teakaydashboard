// GET → every month tab of the Target sheet (for example "Nov 2026", "Dec 2026") as rows of cell values.
// The sheet is read on the server with GOOGLE_API_KEY, so its ID never appears in the page.
// Only signed-in users with Target access reach this (checked in middleware.js and again here).
const A = require("./_lib/auth");

const SHEET = () => A.env("TARGET_SHEET_ID") || "1m4WeHQnbEI0mH7jbATR5AjEMQCuQX0DaQ0H7Xi0XBwM";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// "Nov 2026", "November 2026", "Nov-26" → "2026-11"; anything else → null (that tab is skipped)
function monthOf(title) {
  const m = String(title).trim().toLowerCase().match(/^([a-z]{3})[a-z]*[\s\-_']*(\d{2}|\d{4})$/);
  if (!m) return null;
  const i = MONTHS.indexOf(m[1]);
  if (i < 0) return null;
  const y = m[2].length === 2 ? "20" + m[2] : m[2];
  return y + "-" + String(i + 1).padStart(2, "0");
}

async function google(url) {
  const r = await fetch(url).catch(() => null);
  if (!r) throw A.httpError(502, "Could not reach Google Sheets. Try again in a minute.");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (j.error && j.error.message) || "";
    const hint = {
      400: "Google rejected the request. Check GOOGLE_API_KEY in Vercel.",
      403: 'Google refused access. Share the Target sheet as "Anyone with the link: Viewer" and check the Google Sheets API is turned on for the key.',
      404: "The Target sheet was not found. Check TARGET_SHEET_ID in Vercel.",
    }[r.status] || "Google returned " + r.status + ".";
    throw A.httpError(502, (hint + " " + msg).trim());
  }
  return j;
}

module.exports = A.handler(["GET"], async (req, res) => {
  const u = await A.currentUser(req);
  if (!u) return A.send(res, 401, { error: "Your login has expired. Reload the page to sign in again." });
  if (!u.access.includes("targets")) return A.send(res, 403, { error: "You don't have access to this dashboard." });
  const key = A.env("GOOGLE_API_KEY");
  if (!key) return A.send(res, 500, { error: "GOOGLE_API_KEY is not set in Vercel." });

  const base = "https://sheets.googleapis.com/v4/spreadsheets/" + SHEET();
  const meta = await google(base + "?fields=sheets.properties.title&key=" + encodeURIComponent(key));
  const tabs = (meta.sheets || []).map((s) => s.properties.title).map((t) => ({ title: t, month: monthOf(t) })).filter((t) => t.month);
  if (!tabs.length) return A.send(res, 200, { months: [] });

  const q = tabs.map((t) => "ranges=" + encodeURIComponent("'" + t.title.replace(/'/g, "''") + "'!A1:AD300")).join("&");
  const data = await google(base + "/values:batchGet?" + q + "&valueRenderOption=UNFORMATTED_VALUE&key=" + encodeURIComponent(key));
  const months = tabs.map((t, i) => ({ title: t.title, month: t.month, values: (data.valueRanges[i] && data.valueRanges[i].values) || [] }))
    .sort((a, b) => (a.month < b.month ? -1 : 1));

  res.setHeader("Cache-Control", "private, no-store");
  A.send(res, 200, { months, read: new Date().toISOString() });
});
