// Shared helper: reads the "Daily Log" tab and groups rows by date.
// Files starting with "_" inside /api are not exposed as URLs by Vercel.

const DEFAULT_SHEET_ID = "1Ah47h1WFuaMd2AoN49BBH-KZ0fLYa6swuvzqa-oH0F0";
const DEFAULT_LOG_TAB = "Daily Log";
const DEFAULT_STAFF_TAB = "Staff";

class SheetError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readLog() {
  const key = process.env.GOOGLE_API_KEY;
  const sheetId = process.env.SHEET_ID || DEFAULT_SHEET_ID;
  const logTab = process.env.LOG_TAB || DEFAULT_LOG_TAB;
  if (!key) throw new SheetError(500, "GOOGLE_API_KEY is not set in Vercel environment variables.");

  const range = encodeURIComponent("'" + logTab.replace(/'/g, "''") + "'!A1:Z");
  const url = "https://sheets.googleapis.com/v4/spreadsheets/" + sheetId + "/values/" + range + "?key=" + key;

  let r;
  try {
    r = await fetch(url);
  } catch (e) {
    throw new SheetError(502, "Could not reach Google Sheets: " + e.message);
  }
  if (!r.ok) {
    let msg = "";
    try {
      const body = await r.json();
      msg = (body && body.error && body.error.message) || "";
    } catch (_) {}
    const hints = {
      400: /parse range/i.test(msg)
        ? 'Tab "' + logTab + '" was not found in the sheet. Check LOG_TAB.'
        : "Google rejected the request. Check GOOGLE_API_KEY in Vercel.",
      403: 'Google refused access. Share the sheet as "Anyone with the link: Viewer" and enable the Google Sheets API for this key.',
      404: "Spreadsheet not found. Check SHEET_ID.",
    };
    throw new SheetError(r.status, ((hints[r.status] || "Google returned " + r.status + ".") + " " + msg).trim());
  }

  const data = await r.json();
  const values = data.values || [];
  const header = values[0] || [];
  const groups = {};
  values.slice(1).forEach((row) => {
    const iso = toIsoDate(row[0]);
    if (!iso) return; // rows without a valid date are skipped
    (groups[iso] = groups[iso] || []).push(row);
  });
  return { header, groups };
}

// Reads the Staff tab: name in column A, team in column B.
// Optional: if the tab is missing or unreadable, an empty list is returned.
async function readStaff() {
  const key = process.env.GOOGLE_API_KEY;
  const sheetId = process.env.SHEET_ID || DEFAULT_SHEET_ID;
  const staffTab = process.env.STAFF_TAB || DEFAULT_STAFF_TAB;
  if (!key) return [];
  const range = encodeURIComponent("'" + staffTab.replace(/'/g, "''") + "'!A2:C");
  try {
    const r = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + sheetId + "/values/" + range + "?key=" + key);
    if (!r.ok) return [];
    const data = await r.json();
    return (data.values || [])
      .filter((row) => row[0] && String(row[0]).trim())
      .map((row) => ({ name: String(row[0]).trim(), team: String(row[1] || "").trim(), active: !/^\s*inactive\s*$/i.test(String(row[2] || "")) }));
  } catch (_) {
    return [];
  }
}

// "11/11/2026" (dd/mm/yyyy), "2026-11-11" or "11-11-26" -> "2026-11-11"
function toIsoDate(v) {
  const s = String(v == null ? "" : v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + "-" + pad(m[2]) + "-" + pad(m[3]);
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
  if (!m) return null;
  const year = m[3].length === 2 ? "20" + m[3] : m[3];
  const month = +m[2];
  const day = +m[1];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return year + "-" + pad(month) + "-" + pad(day);
}
function pad(n) {
  return String(n).padStart(2, "0");
}

module.exports = { readLog, readStaff, SheetError };