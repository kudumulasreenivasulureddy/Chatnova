import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { db, uuid, withDbLock } from "../db.js";
import { emitToAll } from "../realtime/realtimeServer.js";

const router = Router();
router.use(requireAuth);

const DAY_MS = 24 * 60 * 60 * 1000;

function isSafeMediaUrl(val) {
  if (!val) return false;
  return /^(\/uploads\/|https?:\/\/)/i.test(String(val).trim());
}

function isSafeBgColor(val) {
  if (!val) return true;
  return /^#[0-9a-f]{3,8}$/i.test(String(val).trim());
}

function isActive(s) {
  return s.expiresAt > Date.now();
}

function publicStatus(s, viewerId) {
  const viewedBy = Array.isArray(s.viewedBy) ? s.viewedBy : [];
  return {
    id: s.id,
    userId: s.userId,
    kind: s.kind,
    text: s.text || null,
    bgColor: s.bgColor || null,
    fileUrl: s.fileUrl || null,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    viewCount: viewedBy.length,
    viewedByMe: viewedBy.includes(viewerId),
  };
}

// POST /api/statuses  { kind: 'text'|'photo'|'video', text?, bgColor?, fileUrl? }
router.post("/", async (req, res) => {
  const { kind, text, bgColor, fileUrl } = req.body || {};
  if (!["text", "photo", "video"].includes(kind)) return res.status(400).json({ error: "Invalid status kind" });
  if (kind === "text" && !text?.trim()) return res.status(400).json({ error: "Status text required" });
  if (kind === "text" && !isSafeBgColor(bgColor)) return res.status(400).json({ error: "Invalid background color" });
  if ((kind === "photo" || kind === "video") && !isSafeMediaUrl(fileUrl)) return res.status(400).json({ error: "Valid media file URL required" });

  const status = await withDbLock(async () => {
    await db.read();
    const s = {
      id: uuid(),
      userId: req.userId,
      kind,
      text: kind === "text" ? text.trim().slice(0, 500) : null,
      bgColor: kind === "text" ? (bgColor || "#128C7E") : null,
      fileUrl: kind !== "text" ? String(fileUrl).trim() : null,
      createdAt: Date.now(),
      expiresAt: Date.now() + DAY_MS,
      viewedBy: [],
    };
    db.data.statuses ||= [];
    db.data.statuses.push(s);
    await db.write();
    return s;
  });
  emitToAll("status:new", { userId: req.userId, statusId: status.id });
  res.status(201).json(publicStatus(status, req.userId));
});

// GET /api/statuses — everyone else's active statuses, grouped by user, newest first per user
router.get("/", async (req, res) => {
  await db.read();
  const active = (db.data.statuses || []).filter((s) => isActive(s) && s.userId !== req.userId);
  const byUser = new Map();
  for (const s of active) {
    if (!byUser.has(s.userId)) byUser.set(s.userId, []);
    byUser.get(s.userId).push(s);
  }
  const result = [...byUser.entries()].map(([userId, items]) => {
    const user = db.data.users.find((u) => u.id === userId);
    items.sort((a, b) => a.createdAt - b.createdAt);
    return {
      userId,
      name: user?.name || "Unknown",
      avatarColor: user?.avatarColor || null,
      avatarUrl: user?.avatarUrl || null,
      allViewed: items.every((s) => (s.viewedBy || []).includes(req.userId)),
      statuses: items.map((s) => publicStatus(s, req.userId)),
    };
  });
  res.json(result);
});

// GET /api/statuses/mine — my own active statuses
router.get("/mine", async (req, res) => {
  await db.read();
  const mine = (db.data.statuses || []).filter((s) => s.userId === req.userId && isActive(s)).sort((a, b) => a.createdAt - b.createdAt);
  res.json(mine.map((s) => publicStatus(s, req.userId)));
});

// POST /api/statuses/:id/view — mark as viewed by me
router.post("/:id/view", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const s = (db.data.statuses || []).find((x) => x.id === req.params.id);
    if (!s || !isActive(s)) return { status: 404, error: "Status not found or expired" };
    s.viewedBy ||= [];
    if (s.userId !== req.userId && !s.viewedBy.includes(req.userId)) {
      s.viewedBy.push(req.userId);
      await db.write();
    }
    return { status: 200 };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.json({ ok: true });
});

// GET /api/statuses/:id/viewers — who viewed my status (own statuses only)
router.get("/:id/viewers", async (req, res) => {
  await db.read();
  const s = (db.data.statuses || []).find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: "Status not found" });
  if (s.userId !== req.userId) return res.status(403).json({ error: "You can only see viewers of your own status" });
  const viewers = (s.viewedBy || []).map((id) => {
    const u = db.data.users.find((x) => x.id === id);
    return { userId: id, name: u?.name || "Unknown", avatarColor: u?.avatarColor || null, avatarUrl: u?.avatarUrl || null };
  });
  res.json(viewers);
});

// DELETE /api/statuses/:id — remove my own status early
router.delete("/:id", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const s = (db.data.statuses || []).find((x) => x.id === req.params.id);
    if (!s) return { status: 404, error: "Status not found" };
    if (s.userId !== req.userId) return { status: 403, error: "You can only delete your own status" };
    db.data.statuses = (db.data.statuses || []).filter((x) => x.id !== req.params.id);
    await db.write();
    return { status: 200 };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  emitToAll("status:delete", { userId: req.userId, statusId: req.params.id });
  res.json({ deleted: true });
});

export default router;
