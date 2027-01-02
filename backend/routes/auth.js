import { Router } from "express";
import crypto from "node:crypto";
import { db, uuid, withDbLock } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { signAccessToken, createSession, rotateSession } from "../services/sessionService.js";
import { otpSendLimiter, otpVerifyLimiter } from "../services/security/rateLimiter.js";
import { getSmsConfig, getAppPublicUrl, getOtpLength, isDemoOtpAllowed, sendOtpSms } from "../services/smsService.js";
import { getEmailConfig, sendEmailOtp } from "../services/emailService.js";
import { emitQrApproved } from "../realtime/realtimeServer.js";

const router = Router();

function hashPassword(password, saltHex = null) {
  const salt = saltHex ? Buffer.from(saltHex, "hex") : crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(password), salt, 64);
  return { hash: derived.toString("hex"), salt: salt.toString("hex") };
}

function verifyPassword(password, storedHash, storedSalt) {
  if (!storedHash || !storedSalt) return false;
  const { hash } = hashPassword(password, storedSalt);
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function makeDefaultUserFields() {
  return {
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
}

function sanitizeUser(u) {
  if (!u) return null;
  const { passwordHash, passwordSalt, ...safe } = u;
  if (safe.appLock) {
    const { pinHash, pinSalt, ...safeLock } = safe.appLock;
    safe.appLock = safeLock;
  }
  return safe;
}

// In-memory short-lived QR device-linking challenges (2-minute TTL, one-time use)
const QR_TTL_MS = 2 * 60 * 1000;
const qrChallenges = new Map(); // sessionId -> { sessionId, secret, code, deviceName, expiresAt, approvedPayload, used }
const qrCodeIndex = new Map(); // 6-char code -> sessionId
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function pruneQrChallenges() {
  const now = Date.now();
  for (const [id, ch] of qrChallenges.entries()) {
    if (now > ch.expiresAt) {
      qrCodeIndex.delete(ch.code);
      qrChallenges.delete(id);
    }
  }
}

function generatePairingCode() {
  let code = "";
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  return code;
}

async function issueUserSession(req, user, { deviceId, deviceName, isNewUser = false }) {
  const finalDeviceId = deviceId || uuid();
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

  const io = req.app.get("io");
  if (io && isNewDevice && !isNewUser) {
    io.to(`user:${user.id}`).emit("security:new-device-login", { deviceName: deviceName || "Unknown device", time: Date.now() });
  }
  return { accessToken, refreshToken, user: sanitizeUser(user), isNewDevice };
}

function normalizePhone(raw) {
  return String(raw || "").replace(/\D/g, "").slice(-10);
}

function hashOtp(phone, code) {
  return crypto.createHash("sha256").update(`${phone}:${code}`).digest("hex");
}

// GET /api/auth/sms-status — Public non-secret config check for Login / Invite UI
router.get("/sms-status", (req, res) => {
  const cfg = getSmsConfig();
  res.json({
    configured: cfg.configured,
    provider: cfg.provider,
    mode: cfg.configured ? "sms" : (isDemoOtpAllowed() ? "demo" : "unconfigured"),
    otpLength: cfg.configured ? getOtpLength() : 4,
    requireRealSms: !isDemoOtpAllowed() && !cfg.configured ? true : (String(process.env.REQUIRE_REAL_SMS || "").toLowerCase() === "true"),
    appPublicUrl: getAppPublicUrl(),
  });
});

// POST /api/auth/send-otp  { phone }
// Rate-limited (5 per 10 min per phone) — brute-force / OTP-spam protection.
// Uses real SMS provider (Twilio / Fast2SMS / MSG91 / 2Factor) when configured;
// refuses demo fallback when REQUIRE_REAL_SMS=true.
router.post("/send-otp", otpSendLimiter, async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (phone.length !== 10) {
    return res.status(400).json({ error: "Valid 10-digit phone number required" });
  }

  const cfg = getSmsConfig();
  if (!cfg.configured && !isDemoOtpAllowed()) {
    return res.status(503).json({
      error: "Real SMS OTP is required on this server (REQUIRE_REAL_SMS=true), but no SMS provider is configured yet.",
    });
  }

  const otpLength = cfg.configured ? getOtpLength() : 4;
  const code = cfg.configured
    ? (otpLength === 6 ? String(crypto.randomInt(100000, 1000000)) : String(crypto.randomInt(1000, 10000)))
    : "1234";
  const expiresAt = Date.now() + 5 * 60 * 1000;

  if (cfg.configured) {
    try {
      await sendOtpSms(phone, code);
    } catch (e) {
      console.error(`[SMS OTP] ${cfg.provider} failed for +91${phone}:`, e.message);
      return res.status(502).json({ error: `SMS delivery failed (${cfg.provider}): ${e.message}` });
    }
  }

  await db.read();
  db.data.otps[phone] = {
    codeHash: hashOtp(phone, code),
    expiresAt,
    mode: cfg.configured ? "sms" : "demo",
  };
  await db.write();

  if (cfg.configured) {
    console.log(`[OTP] Sent real ${otpLength}-digit SMS via ${cfg.provider} to +91${phone.slice(0, 2)}******${phone.slice(-2)}`);
    return res.json({ ok: true, mode: "sms", otpLength, provider: cfg.provider, message: `OTP sent via SMS to +91 ${phone}` });
  }
  console.log(`[OTP] ${phone} -> 1234 (demo mode, valid 5 min)`);
  res.json({ ok: true, mode: "demo", otpLength: 4, provider: "demo", message: "OTP sent (demo mode)", demoHint: "Use 1234 in demo mode" });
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
  if (record?.mode === "demo" && !isDemoOtpAllowed()) {
    return res.status(403).json({ error: "Demo OTP login is disabled on this server." });
  }
  const expectedHash = hashOtp(phone, code);
  const validHash = record?.codeHash
    ? (record.codeHash.length === expectedHash.length &&
       crypto.timingSafeEqual(Buffer.from(record.codeHash, "hex"), Buffer.from(expectedHash, "hex")))
    : (record?.code === code);
  if (!record || !validHash || Date.now() > record.expiresAt) {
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

  res.json({ accessToken, refreshToken, user: sanitizeUser(user), isNewDevice });
});

// POST /api/auth/firebase-exchange  { idToken, deviceId?, deviceName?, method? }
// Verifies a Firebase Auth ID token via Google's Identity Toolkit lookup endpoint
// (requires FIREBASE_API_KEY or VITE_FIREBASE_API_KEY env var — zero extra npm packages!)
// and issues Chatnova's own JWT access + rotating refresh token session.
router.post("/firebase-exchange", otpVerifyLimiter, async (req, res) => {
  const { idToken, deviceId, deviceName, method } = req.body || {};
  if (!idToken) return res.status(400).json({ error: "Firebase idToken is required" });

  const firebaseApiKey = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || "";
  if (!firebaseApiKey) {
    return res.status(503).json({
      error: "Server Firebase verification is not configured. Set FIREBASE_API_KEY in backend/.env or Render Environment.",
    });
  }

  let fbUser = null;
  try {
    const verifyRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    const verifyData = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !Array.isArray(verifyData.users) || !verifyData.users[0]) {
      return res.status(401).json({ error: verifyData.error?.message || "Invalid or expired Firebase token" });
    }
    fbUser = verifyData.users[0];
  } catch (e) {
    return res.status(502).json({ error: `Firebase verification failed: ${e.message}` });
  }

  const normalizedPhone = fbUser.phoneNumber ? normalizePhone(fbUser.phoneNumber) : "";
  const email = fbUser.email ? String(fbUser.email).toLowerCase() : null;
  const uidKey = fbUser.localId;

  await db.read();
  let user = db.data.users.find((u) =>
    (u.firebaseUid && u.firebaseUid === uidKey) ||
    (normalizedPhone && u.phone === normalizedPhone) ||
    (email && u.email && u.email.toLowerCase() === email)
  );

  const isNewUser = !user;
  if (!user) {
    user = {
      id: "u_" + uuid().slice(0, 8),
      phone: normalizedPhone || "",
      email,
      firebaseUid: uidKey,
      authMethod: method || (normalizedPhone ? "phone" : "email"),
      name: fbUser.displayName || (email ? email.split("@")[0] : `User ${normalizedPhone.slice(-4)}`),
      avatarColor: "#00A884",
      avatarUrl: fbUser.photoUrl || null,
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
  } else {
    if (!user.firebaseUid) user.firebaseUid = uidKey;
    if (email && !user.email) user.email = email;
    if (normalizedPhone && !user.phone) user.phone = normalizedPhone;
    user.lastSeen = Date.now();
  }

  const finalDeviceId = deviceId || uuid();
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

  const io = req.app.get("io");
  if (io && isNewDevice && !isNewUser) {
    io.to(`user:${user.id}`).emit("security:new-device-login", { deviceName: deviceName || "Unknown device", time: Date.now() });
  }

  res.json({ accessToken, refreshToken, user: sanitizeUser(user), isNewDevice, provider: "firebase" });
});

// GET /api/auth/email-otp/status — Public non-secret config check for Login UI
router.get("/email-otp/status", (req, res) => {
  res.json(getEmailConfig());
});

// POST /api/auth/email-otp/send  { email }
// Sends a real 6-digit OTP via Brevo (300/day free), Resend (100/day free), or webhook.
// Never fakes OTP delivery or logs users in without verifying the real emailed code.
router.post("/email-otp/send", otpSendLimiter, async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Enter a valid email address" });
  }
  const cfg = getEmailConfig();
  if (!cfg.configured) {
    return res.status(503).json({
      error: "Email OTP service is not configured yet. Add EMAIL_PROVIDER (brevo or resend), EMAIL_API_KEY, and EMAIL_FROM on the server.",
    });
  }

  const code = String(crypto.randomInt(100000, 1000000));
  try {
    await sendEmailOtp(email, code);
  } catch (e) {
    console.error(`[Email OTP] ${cfg.provider} failed for ${email}:`, e.message);
    return res.status(502).json({ error: `Email delivery failed (${cfg.provider}): ${e.message}` });
  }

  await withDbLock(async () => {
    await db.read();
    db.data.emailOtps ||= {};
    db.data.emailOtps[email] = {
      codeHash: hashOtp(email, code),
      expiresAt: Date.now() + 10 * 60 * 1000,
      provider: cfg.provider,
    };
    await db.write();
  });

  res.json({ ok: true, provider: cfg.provider, otpLength: 6, message: `Verification code sent to ${email}` });
});

// POST /api/auth/email-otp/verify  { email, code, name?, phone?, deviceId?, deviceName? }
router.post("/email-otp/verify", otpVerifyLimiter, async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const code = String(req.body?.code || "").trim();
  const name = String(req.body?.name || "").trim().slice(0, 60);
  const phone = req.body?.phone ? normalizePhone(req.body.phone) : "";
  const { deviceId, deviceName } = req.body || {};

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || code.length !== 6) {
    return res.status(400).json({ error: "Enter a valid email and 6-digit OTP code" });
  }

  const outcome = await withDbLock(async () => {
    await db.read();
    db.data.emailOtps ||= {};
    const record = db.data.emailOtps[email];
    const expectedHash = hashOtp(email, code);
    const validHash = record?.codeHash
      && record.codeHash.length === expectedHash.length
      && crypto.timingSafeEqual(Buffer.from(record.codeHash, "hex"), Buffer.from(expectedHash, "hex"));
    if (!record || !validHash || Date.now() > record.expiresAt) {
      return { status: 400, error: "Invalid or expired email OTP code" };
    }
    delete db.data.emailOtps[email];

    let user = db.data.users.find((u) => u.email && u.email.toLowerCase() === email);
    const isNewUser = !user;
    if (!user) {
      user = {
        id: "u_" + uuid().slice(0, 8),
        name: name || email.split("@")[0],
        email,
        emailVerified: true,
        phone: phone && phone.length === 10 ? phone : "",
        authMethod: "email_otp",
        ...makeDefaultUserFields(),
      };
      db.data.users.push(user);
    } else {
      user.emailVerified = true;
      user.lastSeen = Date.now();
    }
    await db.write();
    return { status: 200, user, isNewUser };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });

  const session = await issueUserSession(req, outcome.user, { deviceId, deviceName, isNewUser: outcome.isNewUser });
  res.json({ ...session, provider: "email_otp" });
});

// POST /api/auth/email/register  { name, email, password, phone?, deviceId?, deviceName? }
// Real scrypt password-hashed account registration (zero external API keys needed).
router.post("/email/register", otpVerifyLimiter, async (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 60);
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const phone = req.body?.phone ? normalizePhone(req.body.phone) : "";
  const { deviceId, deviceName } = req.body || {};

  if (!name) return res.status(400).json({ error: "Please enter your name" });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid email address" });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  if (phone && phone.length !== 10) return res.status(400).json({ error: "Phone number must be 10 digits (or leave blank)" });

  await db.read();
  const existingEmailUser = db.data.users.find((u) => u.email && u.email.toLowerCase() === email);
  if (existingEmailUser) {
    // If the user already registered with this email and supplied the matching password, sign them straight in.
    if (existingEmailUser.passwordHash && verifyPassword(password, existingEmailUser.passwordHash, existingEmailUser.passwordSalt)) {
      existingEmailUser.lastSeen = Date.now();
      const session = await issueUserSession(req, existingEmailUser, { deviceId, deviceName, isNewUser: false });
      return res.json({ ...session, provider: "email", existing: true });
    }
    return res.status(409).json({ error: "An account with this email already exists. Switch to Sign In and check your password." });
  }

  const existingPhoneUser = phone ? db.data.users.find((u) => u.phone === phone) : null;
  if (existingPhoneUser) {
    // Upgrade legacy passwordless phone-only accounts (no email/password yet) when no real SMS gateway is active.
    if (!existingPhoneUser.email && !existingPhoneUser.passwordHash && !getSmsConfig().configured) {
      const { hash, salt } = hashPassword(password);
      existingPhoneUser.name = name || existingPhoneUser.name;
      existingPhoneUser.email = email;
      existingPhoneUser.passwordHash = hash;
      existingPhoneUser.passwordSalt = salt;
      existingPhoneUser.authMethod = "email";
      existingPhoneUser.lastSeen = Date.now();
      const session = await issueUserSession(req, existingPhoneUser, { deviceId, deviceName, isNewUser: false });
      return res.json({ ...session, provider: "email", upgradedLegacyAccount: true });
    }
    return res.status(409).json({ error: "This phone number is already linked to another account. Sign in with that email, or leave Phone blank." });
  }

  const { hash, salt } = hashPassword(password);
  const user = {
    id: "u_" + uuid().slice(0, 8),
    name,
    email,
    phone: phone || "",
    passwordHash: hash,
    passwordSalt: salt,
    authMethod: "email",
    ...makeDefaultUserFields(),
  };
  db.data.users.push(user);

  const session = await issueUserSession(req, user, { deviceId, deviceName, isNewUser: true });
  res.status(201).json({ ...session, provider: "email" });
});

// POST /api/auth/email/login  { email, password, deviceId?, deviceName? }
router.post("/email/login", otpVerifyLimiter, async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const { deviceId, deviceName } = req.body || {};

  if (!email || !password) return res.status(400).json({ error: "Email and password are required" });

  await db.read();
  const user = db.data.users.find((u) => u.email && u.email.toLowerCase() === email);
  if (!user) {
    return res.status(401).json({ error: "No account found for this email. Tap 'Create an account' below to register." });
  }
  if (!user.passwordHash || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
    return res.status(401).json({ error: "Incorrect password. Please check and try again." });
  }
  user.lastSeen = Date.now();
  const session = await issueUserSession(req, user, { deviceId, deviceName, isNewUser: false });
  res.json({ ...session, provider: "email" });
});

// POST /api/auth/qr/init  { deviceId?, deviceName? }
// Creates a short-lived WhatsApp-style QR pairing challenge for a new/desktop device.
router.post("/qr/init", (req, res) => {
  pruneQrChallenges();
  const sessionId = crypto.randomBytes(16).toString("hex");
  const secret = crypto.randomBytes(24).toString("hex");
  let code = generatePairingCode();
  while (qrCodeIndex.has(code)) code = generatePairingCode();

  const expiresAt = Date.now() + QR_TTL_MS;
  const challenge = {
    sessionId,
    secret,
    code,
    deviceId: req.body?.deviceId || null,
    deviceName: String(req.body?.deviceName || "Web Browser").slice(0, 80),
    expiresAt,
    used: false,
    approvedPayload: null,
  };
  qrChallenges.set(sessionId, challenge);
  qrCodeIndex.set(code, sessionId);

  const qrPayload = JSON.stringify({ t: "chatnova-link", sid: sessionId, sec: secret });
  res.json({ sessionId, secret, code, qrPayload, expiresAt });
});

// GET /api/auth/qr/status/:sessionId?secret=...  (polling fallback alongside live Socket.IO)
router.get("/qr/status/:sessionId", (req, res) => {
  pruneQrChallenges();
  const ch = qrChallenges.get(String(req.params.sessionId || ""));
  const secret = String(req.query.secret || "");
  if (!ch || !secret || ch.secret !== secret) return res.status(404).json({ status: "expired" });
  if (ch.approvedPayload) {
    const payload = ch.approvedPayload;
    qrChallenges.delete(ch.sessionId);
    qrCodeIndex.delete(ch.code);
    return res.json({ status: "approved", ...payload });
  }
  res.json({ status: "pending", expiresAt: ch.expiresAt });
});

// POST /api/auth/qr/approve  (authenticated — called by an already-logged-in phone/device)
// Accepts either { sessionId, secret } from scanning the QR code OR { code } from manual 6-char entry.
router.post("/qr/approve", requireAuth, async (req, res) => {
  pruneQrChallenges();
  const rawCode = String(req.body?.code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  let ch = null;

  if (req.body?.sessionId && req.body?.secret) {
    const candidate = qrChallenges.get(String(req.body.sessionId));
    if (candidate && candidate.secret === String(req.body.secret)) ch = candidate;
  } else if (rawCode.length === 6) {
    const sid = qrCodeIndex.get(rawCode);
    if (sid) ch = qrChallenges.get(sid);
  }

  if (!ch || ch.used || Date.now() > ch.expiresAt) {
    return res.status(400).json({ error: "QR code expired or invalid. Refresh the code and try again." });
  }
  ch.used = true;

  await db.read();
  const user = db.data.users.find((u) => u.id === req.userId);
  if (!user) return res.status(404).json({ error: "Account not found" });

  const session = await issueUserSession(req, user, {
    deviceId: ch.deviceId || uuid(),
    deviceName: ch.deviceName || "Linked Browser",
    isNewUser: false,
  });

  ch.approvedPayload = session;
  emitQrApproved(ch.sessionId, session);
  res.json({ ok: true, linkedDevice: ch.deviceName });
});

// POST /api/auth/logout — revokes the current device session on the server
router.post("/logout", requireAuth, async (req, res) => {
  await db.read();
  db.data.sessions ||= [];
  const targetDeviceId = req.deviceId || req.body?.deviceId || null;
  if (targetDeviceId) {
    db.data.sessions = db.data.sessions.filter((s) => !(s.userId === req.userId && s.deviceId === targetDeviceId));
  }
  await db.write();
  res.json({ ok: true });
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
