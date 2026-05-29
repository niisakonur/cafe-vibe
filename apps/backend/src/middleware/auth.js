const { verifyToken } = require("../services/authService");

/**
 * Require a valid CafeOwner JWT in the Authorization header.
 * On success, attaches `req.ownerId` and `req.tokenPayload`.
 */
function requireOwner(req, res, next) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ error: "Missing Bearer token" });
  }
  try {
    const payload = verifyToken(token);
    req.ownerId = payload.sub;
    req.tokenPayload = payload;
    next();
  } catch (e) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

module.exports = { requireOwner };
