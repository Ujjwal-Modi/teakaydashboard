// GET → every tab of the Stock Dashboard sheet as rows of cell values.
// The page works out which tab is which from the headers (stock report, distributor list, region map),
// so tab names and column order can change. Read on the server with GOOGLE_API_KEY, so the sheet ID
// never appears in the page. Only signed-in users with Distribution access reach this.
const A = require("./_lib/auth");

const SHEET = () => A.env("DISTRIBUTION_SHEET_ID") || "1N4lDmdDFRe-Fz4zCY_AbFSZugd3JkUMEJLJfIfAqCHY";

async function google(url) {
  const r = await fetch(url).catch(() => null);
  if (!r) throw A.httpError(502, "Could not reach Google Sheets. Try again in a minute.");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (j.error && j.error.message) || "";
    const hint = {
      400: "Google rejected the request. Check GOOGLE_API_KEY in Vercel.",
      403: 'Google refused access. Share the Stock Dashboard sheet as "Anyone with the link: Viewer" and check the Google Sheets API is turned on for the key.',
      404: "The Stock Dashboard sheet was not found. Check DISTRIBUTION_SHEET_ID in Vercel.",
    }[r.status] || "Google returned " + r.status + ".";
    throw A.httpError(502, (hint + " " + msg).trim());
  }
  return j;
}

module.exports = A.handler(["GET"], async (req, res) => {
  const u = await A.currentUser(req);
  if (!u) return A.send(res, 401, { error: "Your login has expired. Reload the page to sign in again." });
  if (!u.access.includes("distribution")) return A.send(res, 403, { error: "You don't have access to this dashboard." });
  const key = A.env("GOOGLE_API_KEY");
  if (!key) return A.send(res, 500, { error: "GOOGLE_API_KEY is not set in Vercel." });

  const base = "https://sheets.googleapis.com/v4/spreadsheets/" + SHEET();
  const meta = await google(base + "?fields=sheets.properties(title,hidden)&key=" + encodeURIComponent(key));
  const titles = (meta.sheets || []).map((s) => s.properties).filter((p) => !p.hidden).map((p) => p.title);
  if (!titles.length) return A.send(res, 200, { tabs: [] });

  const q = titles.map((t) => "ranges=" + encodeURIComponent("'" + t.replace(/'/g, "''") + "'")).join("&");
  const data = await google(base + "/values:batchGet?" + q + "&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&key=" + encodeURIComponent(key));
  const tabs = titles.map((t, i) => ({ title: t, values: (data.valueRanges[i] && data.valueRanges[i].values) || [] }));

  res.setHeader("Cache-Control", "private, no-store");
  A.send(res, 200, { tabs, read: new Date().toISOString() });
});
