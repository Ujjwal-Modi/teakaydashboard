// Shared login code for the API functions (files and folders starting with "_" are not public URLs).
// Users live in Upstash Redis (Vercel Marketplace → Upstash for Redis, free plan is enough).

const crypto = require("crypto");

const COOKIE = "tk_session";
const SESSION_DAYS = 7;

// The dashboards a user can be given. Keep in step with DASHBOARDS in middleware.js.
const DASHBOARDS = [
  { key: "production", name: "Production Dashboard", path: "/production/", desc: "Wastage, broken %, sweepage, scrap, RM variance, breakdown, gas, power and manpower" },
  { key: "distribution", name: "Distribution Dashboard", path: "/distribution/", desc: "Stock in hand of super stockists, stockists and sub stockists, by region, district and item" },
  { key: "daily", name: "Sales Team Report", path: "/daily/", desc: "Daily field report of the sales team, with red flags" },
  { key: "targets", name: "Sales Target Dashboard", path: "/targets/", desc: "Monthly and weekly target vs achievement by cluster and district" },
];
const KEYS = DASHBOARDS.map((d) => d.key);

const env = (n) => process.env[n] || "";
const rootId = () => (env("ADMIN_USER") || "admin").trim().toLowerCase();

// ---------- Redis (Upstash REST) ----------
async function redis(...cmd) {
  const url = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
  const token = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
  if (!url || !token) throw httpError(500, "The user store is not set up. Connect Upstash Redis to this Vercel project.");
  const r = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (j.error) throw httpError(500, "User store error: " + j.error);
  return j.result;
}
const getUser = async (id) => { const s = await redis("GET", "user:" + id); return s ? JSON.parse(s) : null; };
const putUser = async (u) => { await redis("SET", "user:" + u.id, JSON.stringify(u)); await redis("SADD", "users", u.id); };
const delUser = async (id) => { await redis("DEL", "user:" + id); await redis("SREM", "users", id); };
async function listUsers() {
  const ids = (await redis("SMEMBERS", "users")) || [];
  if (!ids.length) return [];
  const vals = await redis("MGET", ...ids.map((i) => "user:" + i));
  return vals.filter(Boolean).map((s) => JSON.parse(s)).sort((a, b) => a.id.localeCompare(b.id));
}

// ---------- Passwords ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return "scrypt$" + salt.toString("hex") + "$" + h.toString("hex");
}
function checkPassword(pw, stored) {
  const [kind, salt, hex] = String(stored || "").split("$");
  if (kind !== "scrypt" || !salt || !hex) return false;
  const h = crypto.scryptSync(String(pw), Buffer.from(salt, "hex"), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(hex, "hex");
  return want.length === h.length && crypto.timingSafeEqual(want, h);
}
const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// Version of the built-in admin's sessions: changes when ADMIN_PASSWORD changes, which signs it out everywhere.
const rootVer = () => crypto.createHash("sha256").update(env("ADMIN_PASSWORD")).digest("hex").slice(0, 12);

// ---------- Sessions (signed cookie, checked against the user store on every request) ----------
const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function secret() {
  const s = env("SESSION_SECRET");
  if (s.length < 32) throw httpError(500, "SESSION_SECRET is missing or shorter than 32 characters in Vercel settings.");
  return s;
}
function makeToken(u) {
  const body = b64u(JSON.stringify({ u: u.id, v: u.root ? rootVer() : u.ver || 0, exp: Date.now() + SESSION_DAYS * 864e5 }));
  return body + "." + b64u(crypto.createHmac("sha256", secret()).update(body).digest());
}
function readToken(tok) {
  const [body, sig] = String(tok || "").split(".");
  if (!body || !sig) return null;
  if (!safeEqual(sig, b64u(crypto.createHmac("sha256", secret()).update(body).digest()))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64").toString()); return p.exp > Date.now() ? p : null; } catch (_) { return null; }
}
const cookies = (req) => Object.fromEntries(String(req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((c) => c[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
const sessionCookie = (tok) => `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

function rootUser() {
  return { id: rootId(), name: "Administrator", access: KEYS.slice(), admin: true, active: true, root: true };
}
// The signed-in user for this request, or null.
async function currentUser(req) {
  const p = readToken(cookies(req)[COOKIE]);
  if (!p) return null;
  if (p.u === rootId()) return env("ADMIN_PASSWORD") && p.v === rootVer() ? rootUser() : null;
  const u = await getUser(p.u);
  if (!u || !u.active || (u.ver || 0) !== p.v) return null;
  return u;
}
const publicUser = (u) => ({ id: u.id, name: u.name || u.id, access: (u.access || []).filter((k) => KEYS.includes(k)), admin: !!u.admin, active: u.active !== false, root: !!u.root, created: u.created || null, lastLogin: u.lastLogin || null });

// ---------- HTTP helpers ----------
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
function send(res, status, obj, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(obj));
}
async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch (_) { return {}; }
}
const query = (req) => Object.fromEntries(new URL(req.url, "http://x").searchParams);
// Blocks form posts from other websites (the cookie is SameSite=Lax as well).
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch (_) { return false; }
}
// Wraps a handler: JSON errors, method check, origin check on writes.
function handler(methods, fn) {
  return async (req, res) => {
    try {
      if (!methods.includes(req.method)) return send(res, 405, { error: "Method not allowed" });
      if (req.method !== "GET" && !sameOrigin(req)) return send(res, 403, { error: "Blocked: request came from another website." });
      await fn(req, res);
    } catch (e) {
      if (!e.status) console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : "Something went wrong on the server." });
    }
  };
}

const ID_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
function checkNewPassword(pw) {
  if (typeof pw !== "string" || pw.length < 8) throw httpError(400, "Password must be at least 8 characters.");
  if (pw.length > 200) throw httpError(400, "Password is too long.");
}

module.exports = {
  COOKIE, DASHBOARDS, KEYS, ID_RE, redis, getUser, putUser, delUser, listUsers,
  hashPassword, checkPassword, safeEqual, rootId, rootUser, makeToken, sessionCookie, clearCookie,
  currentUser, publicUser, httpError, send, readBody, query, handler, checkNewPassword, env,
};