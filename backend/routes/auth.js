import { Router } from "express";
import { db, uuid } from "../db.js";
import { signAccessToken, createSession, rotateSession } from "../services/sessionService.js";
import { otpSendLimiter, otpVerifyLimiter } from "../services/security/rateLimiter.js";

const router = Router();

function normalizePhone(raw) {
  return String(raw || "").replace(/\D/g, "").slice(-10);
}

// POST /api/auth/send-otp  { phone }
// Rate-limited (5 per 10 min per phone) — brute-force / OTP-spam protection.
router.post("/send-otp", otpSendLimiter, async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (phone.length !== 10) {
    return res.status(400).json({ error: "Valid 10-digit phone number required" });
  }

  // TODO(you): Demo mode uses a fixed OTP so you can test without an SMS provider.
  // Swap this block for a real SMS gateway before going to production, e.g.:
  //   Twilio:  await twilioClient.messages.create({ to: phone, body: `Your code is ${code}` })
  //   MSG91 / other Indian providers also work well for OTP delivery.
  // Required env vars once you wire a provider in: SMS_PROVIDER, SMS_API_KEY, SMS_SENDER_ID
  const code = "1234";
  const expiresAt = Date.now() + 5 * 60 * 1000;

  await db.read();
  db.data.otps[phone] = { code, expiresAt };
  await db.write();

  console.log(`[OTP] ${phone} -> ${code} (demo mode, valid 5 min)`);
  res.json({ ok: true, message: "OTP sent", demoHint: "Use 1234 in demo mode" });
});

// POST /api/auth/verify-otp  { phone, code, name?, deviceId, deviceName }
// Rate-limited (8 attempts per 10 min per phone) — brute-force protection on the OTP itself.
// deviceId should be a stable per-device identifier generated once on the client
// (e.g. stored in localStorage) — this is what powers Multi-device Login / Device Manager.
router.post("/verify-otp", otpVerifyLimiter, async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const code = String(req.body?.code || "").trim();
  const { name, deviceId, deviceName } = req.body || {};

  if (phone.length !== 10) {
    return res.status(400).json({ error: "Valid 10-digit phone number required" });
  }

  await db.read();
  const record = db.data.otps[phone];
  if (!record || record.code !== code || Date.now() > record.expiresAt) {
    return res.status(400).json({ error: "Invalid or expired OTP" });
  }
  delete db.data.otps[phone];

  let user = db.data.users.find((u) => u.phone === phone);
  const isNewUser = !user;
  if (!user) {
    user = {
      id: "u_" + uuid().slice(0, 8),
      phone,
      name: name?.trim() || `User ${phone.slice(-4)}`,
      avatarColor: "#00A884",
      status: "",
      lastSeen: Date.now(),
      createdAt: Date.now(),
      privacySettings: {
        lastSeen: "everyone", onlineStatus: "everyone", profilePhoto: "everyone", about: "everyone",
        readReceipts: "everyone", typingIndicator: "everyone",
        whoCanAddToGroups: "everyone", whoCanCall: "everyone", whoCanMessage: "everyone",
      },
      appLock: { enabled: false, pinHash: null, pinSalt: null, autoLockMinutes: 1 },
      webauthnCredentials: [],
    };
    db.data.users.push(user);
  }

  const finalDeviceId = deviceId || uuid();

  // V4: New-device login detection — a device is "new" if this user has no existing
  // session for it. Recorded to loginHistory regardless, flagged when new, and the
  // frontend can surface a "New login on <device>" notice from the Privacy Dashboard
  // or (if the user is connected elsewhere) a real-time Socket.IO notice from server.js.
  db.data.sessions ||= [];
  const isNewDevice = isNewUser || !db.data.sessions.some((s) => s.userId === user.id && s.deviceId === finalDeviceId);

  db.data.loginHistory ||= [];
  db.data.loginHistory.push({
    id: uuid(), userId: user.id, deviceId: finalDeviceId,
    deviceName: deviceName || "Unknown device", isNewDevice,
    userAgent: req.headers["user-agent"] || "",
    ip: req.ip, time: Date.now(),
  });

  await db.write();

  const accessToken = signAccessToken(user.id, finalDeviceId);
  const { refreshToken } = await createSession(user.id, {
    deviceId: finalDeviceId,
    deviceName: deviceName || "Unknown device",
    userAgent: req.headers["user-agent"] || "",
  });

  // Notify any OTHER already-connected session for this user in real time.
  const io = req.app.get("io");
  if (io && isNewDevice && !isNewUser) {
    io.to(`user:${user.id}`).emit("security:new-device-login", { deviceName: deviceName || "Unknown device", time: Date.now() });
  }

  res.json({ accessToken, refreshToken, user, isNewDevice });
});

// POST /api/auth/refresh  { refreshToken }
// Access tokens are short-lived (15m); the client calls this silently to get a new one
// without forcing the user to re-enter an OTP. Refresh tokens ROTATE on every use
// (see sessionService.rotateSession) — if a stolen refresh token is used, the legitimate
// device's next refresh will fail, which is a detectable signal of compromise.
router.post("/refresh", async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) return res.status(400).json({ error: "refreshToken required" });

  try {
    const { accessToken, refreshToken: newRefreshToken } = await rotateSession(refreshToken);
    res.json({ accessToken, refreshToken: newRefreshToken });
  } catch (e) {
    res.status(401).json({ error: e.message });
  }
});

export default router;
