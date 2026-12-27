import crypto from "crypto";
import { db } from "../../db.js";

// Uses Node's built-in `crypto.scrypt` — a real, audited password-hashing KDF (not a
// homemade algorithm). A random per-user salt is stored alongside the hash, standard practice.

function scryptHash(pin, salt) {
  return crypto.scryptSync(pin, salt, 64).toString("hex");
}

export async function setPin(userId, pin) {
  if (!/^\d{4,8}$/.test(pin)) throw new Error("PIN must be 4-8 digits");
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");

  const salt = crypto.randomBytes(16).toString("hex");
  user.appLock = { enabled: true, pinHash: scryptHash(pin, salt), pinSalt: salt, autoLockMinutes: user.appLock?.autoLockMinutes || 1 };
  await db.write();
  return { enabled: true, autoLockMinutes: user.appLock.autoLockMinutes };
}

export async function verifyPin(userId, pin) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user?.appLock?.enabled) return { valid: false, reason: "App lock not enabled" };

  const candidate = scryptHash(pin, user.appLock.pinSalt);
  // Constant-time compare to avoid timing attacks leaking the correct PIN byte-by-byte.
  const valid = candidate.length === user.appLock.pinHash.length &&
    crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(user.appLock.pinHash));
  return { valid };
}

export async function disablePin(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");
  user.appLock = { enabled: false, pinHash: null, pinSalt: null, autoLockMinutes: user.appLock?.autoLockMinutes || 1 };
  await db.write();
  return { enabled: false };
}

export async function setAutoLockMinutes(userId, minutes) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");
  user.appLock ||= { enabled: false, pinHash: null, pinSalt: null };
  user.appLock.autoLockMinutes = Math.max(0, Math.min(60, Number(minutes) || 1));
  await db.write();
  return user.appLock;
}

export async function getAppLockStatus(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  return { enabled: !!user?.appLock?.enabled, autoLockMinutes: user?.appLock?.autoLockMinutes ?? 1 };
}
