// Vercel serverless function: GET /api/sheets
// Returns the "Daily Log" tab grouped by date (one group per day, oldest first),
// plus the Staff tab (name and team).
// The Google API key stays on the server (GOOGLE_API_KEY in Vercel).

const { readLog, readStaff } = require("./_sheet.js");
const { currentUser } = require("./_lib/auth");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

module.exports = async function handler(req, res) {
  // Login check (also done in middleware.js): only users with Sales Team Report access.
  const u = await currentUser(req).catch(() => null);
  if (!u) return res.status(401).json({ error: "Your login has expired. Reload the page to sign in again." });
  if (!u.access.includes("daily")) return res.status(403).json({ error: "You don't have access to this dashboard." });
  try {
    const [{ header, groups }, staff] = await Promise.all([readLog(), readStaff()]);
    const tabs = Object.keys(groups)
      .sort()
      .map((iso) => {
        const [y, m, d] = iso.split("-").map(Number);
        return { title: d + " " + MONTHS[m - 1] + " " + y, date: iso, values: [header].concat(groups[iso]) };
      });
    res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=30");
    return res.status(200).json({ tabs: tabs, staff: staff });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message });
  }
};