// POST or GET → clears the session cookie.
const A = require("../_lib/auth");

module.exports = A.handler(["POST", "GET"], async (req, res) => {
  if (req.method === "GET") {
    res.statusCode = 302;
    res.setHeader("Set-Cookie", A.clearCookie());
    res.setHeader("Location", "/login");
    return res.end();
  }
  A.send(res, 200, { ok: true }, { "Set-Cookie": A.clearCookie() });
});
