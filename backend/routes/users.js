import { Router } from "express";
import { db, withDbLock } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { emitToAll, kickAllUserSessions } from "../realtime/realtimeServer.js";

const router = Router();
router.use(requireAuth);

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

function sanitizeUser(u) {
  if (!u) return null;
  const { passwordHash, passwordSalt, ...safe } = u;
  if (safe.appLock) {
    const { pinHash, pinSalt, ...safeLock } = safe.appLock;
    safe.appLock = safeLock;
  }
  return safe;
}

// GET /api/users/me
router.get("/me", async (req, res) => {
  await db.read();
  const user = db.data.users.find((u) => u.id === req.userId);
  if (!user) return res.status(404).json({ error: "User not found" });
  const activeSession = Array.isArray(db.data.sessions) && db.data.sessions.some((s) => s.userId === user.id && (!req.deviceId || s.deviceId === req.deviceId));
  if (!activeSession) return res.status(401).json({ error: "Session revoked or expired. Please sign in again." });
  res.json(sanitizeUser(user));
});

// GET /api/users/username-available/:username
router.get("/username-available/:username", async (req, res) => {
  await db.read();
  const uname = req.params.username.toLowerCase();
  if (!USERNAME_RE.test(uname)) return res.json({ available: false, reason: "3-20 lowercase letters, numbers, or underscores" });
  const taken = db.data.users.some((u) => u.id !== req.userId && u.username === uname);
  res.json({ available: !taken });
});

function isSafeAvatarUrl(val) {
  if (!val) return true;
  const s = String(val).trim();
  return /^(\/uploads\/|https?:\/\/)/i.test(s);
}

// PATCH /api/users/me  { name?, status?, avatarColor?, avatarUrl?, username? }
router.patch("/me", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const user = db.data.users.find((u) => u.id === req.userId);
    if (!user) return { status: 404, error: "User not found" };

    const { name, status, avatarColor, avatarUrl, username } = req.body;
    if (avatarUrl !== undefined && avatarUrl !== null && !isSafeAvatarUrl(avatarUrl)) {
      return { status: 400, error: "Invalid avatar URL" };
    }
    if (name !== undefined) user.name = name.trim() || user.name;
    if (status !== undefined) user.status = status;
    if (avatarColor !== undefined) user.avatarColor = avatarColor;
    if (avatarUrl !== undefined) user.avatarUrl = avatarUrl;
    if (username !== undefined) {
      const uname = username.trim().toLowerCase();
      if (uname === "") {
        user.username = null;
      } else {
        if (!USERNAME_RE.test(uname)) return { status: 400, error: "Username must be 3-20 lowercase letters, numbers, or underscores" };
        const taken = db.data.users.some((u) => u.id !== req.userId && u.username === uname);
        if (taken) return { status: 409, error: "That username is already taken" };
        user.username = uname;
      }
    }

    await db.write();
    return { status: 200, user: { ...user } };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  const user = outcome.user;
  emitToAll("user:updated", {
    id: user.id,
    name: user.name,
    status: user.status,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl || null,
    username: user.username || null,
  });
  res.json(sanitizeUser(user));
});

// DELETE /api/users/me — permanently delete my account and scrub personal data.
// Chats/messages are kept (so other participants' history isn't destroyed) but the
// account is removed and can't log in again; group memberships are dropped.
router.delete("/me", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const user = db.data.users.find((u) => u.id === req.userId);
    if (!user) return { status: 404, error: "User not found" };

    db.data.users = db.data.users.filter((u) => u.id !== req.userId);
    for (const chat of db.data.chats) {
      if (chat.type === "group") chat.members = chat.members.filter((id) => id !== req.userId);
    }
    db.data.sessions = (db.data.sessions || []).filter((s) => s.userId !== req.userId);
    db.data.contacts = (db.data.contacts || []).filter((c) => c.ownerId !== req.userId);
    db.data.statuses = (db.data.statuses || []).filter((s) => s.userId !== req.userId);

    await db.write();
    return { status: 200 };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  kickAllUserSessions(req.userId, "Account deleted");
  res.json({ deleted: true });
});

// GET /api/users/find?q=<exact email | 10-digit phone | username | partial name>
// Privacy-safe lookup: never returns bulk emails or password hashes.
router.get("/find", async (req, res) => {
  const raw = String(req.query.q || "").trim();
  if (raw.length < 2) return res.json([]);
  const lower = raw.toLowerCase().replace(/^@/, "");
  const digits = raw.replace(/\D/g, "");
  await db.read();
  const matches = db.data.users.filter((u) => {
    if (u.id === req.userId) return false;
    if (u.email && u.email.toLowerCase() === lower) return true;
    if (u.username && u.username.toLowerCase() === lower) return true;
    if (digits.length >= 4 && u.phone && u.phone.includes(digits)) return true;
    if (u.name && u.name.toLowerCase().includes(lower)) return true;
    return false;
  });
  res.json(matches.slice(0, 20).map(({ id, name, username, phone, avatarColor, avatarUrl, status }) => ({
    id, name, username, phoneHint: phone ? `•••• ${phone.slice(-4)}` : null, avatarColor, avatarUrl, status,
  })));
});

// GET /api/users — list other users (for starting a chat / creating a group)
router.get("/", async (req, res) => {
  await db.read();
  const others = db.data.users.filter((u) => u.id !== req.userId);
  res.json(others.map(({ id, name, username, avatarColor, avatarUrl, status }) => ({ id, name, username, avatarColor, avatarUrl, status })));
});

export default router;
