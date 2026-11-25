// POST { current, password } → a user changes their own password (signs out their other devices).
const A = require("../_lib/auth");

module.exports = A.handler(["POST"], async (req, res) => {
  const me = await A.currentUser(req);
  if (!me) return A.send(res, 401, { error: "Not signed in." });
  if (me.root) return A.send(res, 400, { error: "The built-in administrator's password is set in Vercel (ADMIN_PASSWORD)." });
  const b = await A.readBody(req);
  if (!A.checkPassword(String(b.current || ""), me.hash)) return A.send(res, 400, { error: "Your current password is wrong." });
  A.checkNewPassword(b.password);
  me.hash = A.hashPassword(b.password);
  me.ver = (me.ver || 0) + 1;
  await A.putUser(me);
  A.send(res, 200, { ok: true }, { "Set-Cookie": A.sessionCookie(A.makeToken(me)) });
});
