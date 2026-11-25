// GET → the signed-in user and the dashboards they can open.
const A = require("../_lib/auth");

module.exports = A.handler(["GET"], async (req, res) => {
  const u = await A.currentUser(req);
  if (!u) return A.send(res, 401, { error: "Not signed in." });
  const p = A.publicUser(u);
  A.send(res, 200, { ...p, dashboards: A.DASHBOARDS.filter((d) => p.access.includes(d.key)) });
});
