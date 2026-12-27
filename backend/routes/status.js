import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { db, uuid } from "../db.js";
import { emitToAll } from "../realtime/realtimeServer.js";

const router = Router();
router.use(requireAuth);

const DAY_MS = 24 * 60 * 60 * 1000;

function isActive(s) {
  return s.expiresAt > Date.now();
}

function publicStatus(s, viewerId) {
  return {
    id: s.id,
    userId: s.userId,
    kind: s.kind,
    text: s.text || null,
    bgColor: s.bgColor || null,
    fileUrl: s.fileUrl || null,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    viewCount: s.viewedBy.length,
    viewedByMe: s.viewedBy.includes(viewerId),
  };
}

// POST /api/statuses  { kind: 'text'|'photo'|'video', text?, bgColor?, fileUrl? }
router.post("/", async (req, res) => {
  const { kind, text, bgColor, fileUrl } = req.body;
  if (kind === "text" && !text?.trim()) return res.status(400).json({ error: "Status text required" });
  if ((kind === "photo" || kind === "video") && !fileUrl) return res.status(400).json({ error: "Media file required" });
  if (!["text", "photo", "video"].includes(kind)) return res.status(400).json({ error: "Invalid status kind" });

  await db.read();
  const status = {
    id: uuid(),
    userId: req.userId,
    kind,
    text: kind === "text" ? text.trim() : null,
    bgColor: kind === "text" ? (bgColor || "#128C7E") : null,
    fileUrl: kind !== "text" ? fileUrl : null,
    createdAt: Date.now(),
    expiresAt: Date.now() + DAY_MS,
    viewedBy: [],
  };
  db.data.statuses ||= [];
  db.data.statuses.push(status);
  await db.write();
  emitToAll("status:new", { userId: req.userId, statusId: status.id });
  res.status(201).json(publicStatus(status, req.userId));
});

// GET /api/statuses — everyone else's active statuses, grouped by user, newest first per user
router.get("/", async (req, res) => {
  await db.read();
  const active = db.data.statuses.filter((s) => isActive(s) && s.userId !== req.userId);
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
      allViewed: items.every((s) => s.viewedBy.includes(req.userId)),
      statuses: items.map((s) => publicStatus(s, req.userId)),
    };
  });
  res.json(result);
});

// GET /api/statuses/mine — my own active statuses
router.get("/mine", async (req, res) => {
  await db.read();
  const mine = db.data.statuses.filter((s) => s.userId === req.userId && isActive(s)).sort((a, b) => a.createdAt - b.createdAt);
  res.json(mine.map((s) => publicStatus(s, req.userId)));
});

// POST /api/statuses/:id/view — mark as viewed by me
router.post("/:id/view", async (req, res) => {
  await db.read();
  const s = db.data.statuses.find((x) => x.id === req.params.id);
  if (!s || !isActive(s)) return res.status(404).json({ error: "Status not found or expired" });
  if (s.userId !== req.userId && !s.viewedBy.includes(req.userId)) {
    s.viewedBy.push(req.userId);
    await db.write();
  }
  res.json({ ok: true });
});

// GET /api/statuses/:id/viewers — who viewed my status (own statuses only)
router.get("/:id/viewers", async (req, res) => {
  await db.read();
  const s = db.data.statuses.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: "Status not found" });
  if (s.userId !== req.userId) return res.status(403).json({ error: "You can only see viewers of your own status" });
  const viewers = s.viewedBy.map((id) => {
    const u = db.data.users.find((x) => x.id === id);
    return { userId: id, name: u?.name || "Unknown", avatarColor: u?.avatarColor || null, avatarUrl: u?.avatarUrl || null };
  });
  res.json(viewers);
});

// DELETE /api/statuses/:id — remove my own status early
router.delete("/:id", async (req, res) => {
  await db.read();
  const s = db.data.statuses.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: "Status not found" });
  if (s.userId !== req.userId) return res.status(403).json({ error: "You can only delete your own status" });
  db.data.statuses = (db.data.statuses || []).filter((x) => x.id !== req.params.id);
  await db.write();
  emitToAll("status:delete", { userId: req.userId, statusId: req.params.id });
  res.json({ deleted: true });
});

export default router;
