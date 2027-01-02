import jwt from "jsonwebtoken";
import crypto from "crypto";
import { db, uuid, withDbLock } from "../db.js";

const ACCESS_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-refresh-secret-change-me";
const ACCESS_EXPIRES_IN = "15m";
const REFRESH_EXPIRES_DAYS = 30;

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function signAccessToken(userId, deviceId = null) {
  return jwt.sign({ userId, deviceId }, ACCESS_SECRET, { expiresIn: ACCESS_EXPIRES_IN });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, ACCESS_SECRET); // throws if invalid/expired
}

/**
 * Creates (or refreshes) a session for a specific device and returns a refresh token.
 * Each device gets its own session row so the user can see + revoke devices individually
 * (Multi-device Login + Device Manager).
 */
export async function createSession(userId, { deviceId, deviceName, userAgent }) {
  return withDbLock(async () => {
    await db.read();
    db.data.sessions ||= [];

    const refreshToken = crypto.randomBytes(48).toString("hex");
    const refreshTokenHash = hashToken(refreshToken);
    const now = Date.now();

    // Reuse the session row if this exact device already has one (keeps device list clean).
    let session = db.data.sessions.find((s) => s.userId === userId && s.deviceId === deviceId);
    if (session) {
      session.refreshTokenHash = refreshTokenHash;
      session.lastActiveAt = now;
      session.expiresAt = now + REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000;
    } else {
      session = {
        id: uuid(),
        userId,
        deviceId,
        deviceName: deviceName || "Unknown device",
        userAgent: userAgent || "",
        refreshTokenHash,
        createdAt: now,
        lastActiveAt: now,
        expiresAt: now + REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
      };
      db.data.sessions.push(session);
    }
    await db.write();
    return { refreshToken, session };
  });
}

export async function rotateSession(refreshToken) {
  return withDbLock(async () => {
    await db.read();
    db.data.sessions ||= [];
    const hash = hashToken(refreshToken);
    const session = db.data.sessions.find((s) => s.refreshTokenHash === hash);
    if (!session) throw new Error("Invalid refresh token");
    if (session.expiresAt < Date.now()) throw new Error("Refresh token expired");

    const newRefreshToken = crypto.randomBytes(48).toString("hex");
    session.refreshTokenHash = hashToken(newRefreshToken);
    session.lastActiveAt = Date.now();
    session.expiresAt = Date.now() + REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000;
    await db.write();

    return { accessToken: signAccessToken(session.userId, session.deviceId), refreshToken: newRefreshToken, userId: session.userId, deviceId: session.deviceId };
  });
}

export async function listSessions(userId) {
  await db.read();
  db.data.sessions ||= [];
  return db.data.sessions
    .filter((s) => s.userId === userId)
    .map(({ refreshTokenHash, ...safe }) => safe)
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
}

export async function revokeSession(userId, sessionId) {
  return withDbLock(async () => {
    await db.read();
    db.data.sessions ||= [];
    const target = db.data.sessions.find((s) => s.id === sessionId && s.userId === userId);
    if (!target) return null;
    db.data.sessions = db.data.sessions.filter((s) => !(s.id === sessionId && s.userId === userId));
    await db.write();
    return target;
  });
}

// V4: "Logout all other devices" — keeps only the calling device's session.
export async function revokeAllOtherSessions(userId, keepDeviceId) {
  return withDbLock(async () => {
    await db.read();
    db.data.sessions ||= [];
    const before = db.data.sessions.length;
    db.data.sessions = db.data.sessions.filter((s) => !(s.userId === userId && s.deviceId !== keepDeviceId));
    await db.write();
    return before - db.data.sessions.length; // count of sessions removed
  });
}

// V4: "Logout all devices" (e.g. after a suspected compromise) — removes every session,
// including the current one. The frontend should immediately clear local tokens too.
export async function revokeAllSessions(userId) {
  return withDbLock(async () => {
    await db.read();
    db.data.sessions ||= [];
    const before = db.data.sessions.length;
    db.data.sessions = db.data.sessions.filter((s) => s.userId !== userId);
    await db.write();
    return before - db.data.sessions.length;
  });
}
