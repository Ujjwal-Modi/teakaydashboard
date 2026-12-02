// Runs on Vercel before every request. Checks the login cookie and which dashboards the user may open.
// Pages without a valid login go to /login; API calls get a 401/403 JSON answer.

export const config = { matcher: ["/((?!_vercel).*)"] };

const COOKIE = "tk_session";

// Paths anyone can reach without logging in.
const PUBLIC = [/^\/login(\.html)?$/, /^\/portal\//, /^\/api\/auth\/(login|logout)$/, /^\/favicon\.ico$/];

// Which access each path needs. Keep the keys in step with DASHBOARDS in api/_lib/auth.js.
const AREAS = [
  [/^\/production\//, "production"], [/^\/api\/production$/, "production"],
  [/^\/distribution\//, "distribution"], [/^\/api\/distribution$/, "distribution"],
  [/^\/daily\//, "daily"], [/^\/api\/sheets$/, "daily"],
  [/^\/targets\//, "targets"], [/^\/api\/targets$/, "targets"],
  [/^\/admin\//, "admin"], [/^\/api\/admin\//, "admin"],
];
// Files in the project that should never be served.
const BLOCKED = [/^\/(README\.md|package\.json|vercel\.json|middleware\.js|\.gitignore|\.env.*)$/i, /^\/api\/_/];

const enc = new TextEncoder();
const env = (n) => (typeof process !== "undefined" && process.env && process.env[n]) || "";
const b64uToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function readToken(tok) {
  const secret = env("SESSION_SECRET");
  const [body, sig] = String(tok || "").split(".");
  if (secret.length < 32 || !body || !sig) return null;
  try {
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("HMAC", key, b64uToBytes(sig), enc.encode(body)))) return null;
    const p = JSON.parse(new TextDecoder().decode(b64uToBytes(body)));
    return p.exp > Date.now() ? p : null;
  } catch (_) { return null; }
}

async function redisGet(key) {
  const url = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
  const token = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
  const r = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(["GET", key]) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function userOf(req) {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)"));
  const p = await readToken(m && decodeURIComponent(m[1]));
  if (!p) return null;
  const rootId = (env("ADMIN_USER") || "admin").trim().toLowerCase();
  if (p.u === rootId) {
    const pw = env("ADMIN_PASSWORD");
    if (!pw) return null;
    const v = hex(await crypto.subtle.digest("SHA-256", enc.encode(pw))).slice(0, 12);
    return p.v === v ? { id: rootId, admin: true, access: ["production", "distribution", "daily", "targets"] } : null;
  }
  const s = await redisGet("user:" + p.u);
  const u = s ? JSON.parse(s) : null;
  if (!u || !u.active || (u.ver || 0) !== p.v) return null;
  return u;
}

const json = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export default async function middleware(req) {
  const url = new URL(req.url);
  const path = url.pathname;
  const isApi = path.startsWith("/api/");

  if (BLOCKED.some((r) => r.test(path))) return new Response("Not found", { status: 404 });
  if (PUBLIC.some((r) => r.test(path))) return;
  // /daily → /daily/ so the dashboards' own relative links work
  if (/^\/(production|distribution|daily|targets|admin)$/.test(path)) return Response.redirect(new URL(path + "/" + url.search, url), 308);

  let user;
  try { user = await userOf(req); }
  catch (e) { return isApi ? json(503, "The login check is not available right now. Try again in a minute.") : new Response("The login check is not available right now. Please reload in a minute.", { status: 503 }); }

  if (!user) {
    if (isApi) return json(401, "Your login has expired. Reload the page to sign in again.");
    return Response.redirect(new URL("/login?next=" + encodeURIComponent(path + url.search), url), 302);
  }

  const need = (AREAS.find(([r]) => r.test(path)) || [])[1];
  const ok = !need || (need === "admin" ? !!user.admin : (user.access || []).includes(need));
  if (!ok) {
    if (isApi) return json(403, need === "admin" ? "Only administrators can do this." : "You don't have access to this dashboard.");
    return Response.redirect(new URL("/?denied=" + need, url), 302);
  }
  // allowed: let the request through
}
