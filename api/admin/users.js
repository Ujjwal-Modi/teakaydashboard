// Admin only.
//   GET                      → all users
//   POST   { id, name, password, access[], admin, active }  → create
//   PATCH  ?id=  { name?, password?, access?, admin?, active? } → change
//   DELETE ?id=              → delete
const A = require("../_lib/auth");

function cleanAccess(a) {
  if (!Array.isArray(a)) throw A.httpError(400, "Access must be a list.");
  return A.KEYS.filter((k) => a.includes(k));
}

module.exports = A.handler(["GET", "POST", "PATCH", "DELETE"], async (req, res) => {
  const me = await A.currentUser(req);
  if (!me) return A.send(res, 401, { error: "Not signed in." });
  if (!me.admin) return A.send(res, 403, { error: "Only administrators can manage users." });

  if (req.method === "GET") {
    const users = (await A.listUsers()).map(A.publicUser);
    return A.send(res, 200, { me: me.id, root: A.publicUser(A.rootUser()), users, dashboards: A.DASHBOARDS });
  }

  const b = req.method === "DELETE" ? {} : await A.readBody(req);

  if (req.method === "POST") {
    const id = String(b.id || "").trim().toLowerCase();
    if (!A.ID_RE.test(id)) throw A.httpError(400, "Login ID: 3 to 32 characters, small letters, numbers, dot, dash or underscore, starting with a letter or number.");
    if (id === A.rootId()) throw A.httpError(400, "That login ID is used by the built-in administrator.");
    if (await A.getUser(id)) throw A.httpError(409, "A user with this login ID already exists.");
    A.checkNewPassword(b.password);
    const u = {
      id, name: String(b.name || "").trim().slice(0, 80) || id,
      hash: A.hashPassword(b.password), access: cleanAccess(b.access || []),
      admin: !!b.admin, active: b.active !== false, ver: 1,
      created: new Date().toISOString(), createdBy: me.id, lastLogin: null,
    };
    await A.putUser(u);
    return A.send(res, 201, { ok: true, user: A.publicUser(u) });
  }

  const id = String(A.query(req).id || "").trim().toLowerCase();
  if (id === A.rootId()) throw A.httpError(400, "The built-in administrator is set in Vercel and can't be changed here.");
  const u = await A.getUser(id);
  if (!u) throw A.httpError(404, "User not found.");

  if (req.method === "DELETE") {
    if (id === me.id) throw A.httpError(400, "You can't delete your own login.");
    await A.delUser(id);
    return A.send(res, 200, { ok: true });
  }

  // PATCH
  let signOut = false;
  if (b.name !== undefined) u.name = String(b.name).trim().slice(0, 80) || u.id;
  if (b.access !== undefined) u.access = cleanAccess(b.access);
  if (b.admin !== undefined) {
    if (id === me.id && !b.admin) throw A.httpError(400, "You can't remove your own admin rights.");
    u.admin = !!b.admin;
  }
  if (b.active !== undefined) {
    if (id === me.id && !b.active) throw A.httpError(400, "You can't switch off your own login.");
    if (u.active && !b.active) signOut = true;
    u.active = !!b.active;
  }
  if (b.password !== undefined && b.password !== "") {
    A.checkNewPassword(b.password);
    u.hash = A.hashPassword(b.password);
    signOut = true;
  }
  if (b.signOut) signOut = true;
  if (signOut) u.ver = (u.ver || 0) + 1; // ends this user's open sessions everywhere
  u.updated = new Date().toISOString();
  await A.putUser(u);
  // Changing your own password keeps you signed in on this device.
  const headers = id === me.id && signOut ? { "Set-Cookie": A.sessionCookie(A.makeToken(u)) } : {};
  A.send(res, 200, { ok: true, user: A.publicUser(u) }, headers);
});
