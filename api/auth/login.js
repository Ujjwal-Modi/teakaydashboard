// POST { id, password } → sets the session cookie.
const A = require("../_lib/auth");

const MAX_FAILS = 10;      // wrong passwords allowed per login ID ...
const LOCK_SECONDS = 900;  // ... within 15 minutes

module.exports = A.handler(["POST"], async (req, res) => {
  const b = await A.readBody(req);
  const id = String(b.id || "").trim().toLowerCase();
  const pw = String(b.password || "");
  if (!id || !pw) return A.send(res, 400, { error: "Enter your login ID and password." });

  const failKey = "fail:" + id;
  const fails = Number(await A.redis("GET", failKey)) || 0;
  if (fails >= MAX_FAILS) return A.send(res, 429, { error: "Too many wrong passwords. Try again in 15 minutes." });

  let user = null;
  if (id === A.rootId()) {
    const rootPw = A.env("ADMIN_PASSWORD");
    if (rootPw && A.safeEqual(pw, rootPw)) user = A.rootUser();
  } else {
    const u = await A.getUser(id);
    if (u && A.checkPassword(pw, u.hash)) {
      if (!u.active) return A.send(res, 403, { error: "This login is switched off. Ask the administrator." });
      u.lastLogin = new Date().toISOString();
      await A.putUser(u);
      user = u;
    }
  }
  if (!user) {
    const n = await A.redis("INCR", failKey);
    if (n === 1) await A.redis("EXPIRE", failKey, LOCK_SECONDS);
    return A.send(res, 401, { error: "Wrong login ID or password." });
  }
  await A.redis("DEL", failKey);
  A.send(res, 200, { ok: true, user: A.publicUser(user) }, { "Set-Cookie": A.sessionCookie(A.makeToken(user)) });
});
