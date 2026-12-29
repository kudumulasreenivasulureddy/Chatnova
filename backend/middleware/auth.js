import { verifyAccessToken } from "../services/sessionService.js";

// Kept exported for any code that still imports JWT_SECRET directly.
export const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing token" });

  try {
    const payload = verifyAccessToken(token);
    req.userId = payload.userId;
    req.deviceId = payload.deviceId || null;
    next();
  } catch (e) {
    // Distinguish expired vs invalid so the frontend knows when to call /auth/refresh
    // rather than forcing a full re-login.
    const code = e.name === "TokenExpiredError" ? "TOKEN_EXPIRED" : "TOKEN_INVALID";
    return res.status(401).json({ error: "Invalid or expired token", code });
  }
}
