import { Router } from "express";
import { db, uuid } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// POST /api/chats/:chatId/schedule  { text, sendAt (ms timestamp), kind?, fileUrl? }
router.post("/:chatId/schedule", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });

  const { text, sendAt, kind, fileUrl } = req.body;
  const sendAtMs = Number(sendAt);
  if (!text?.trim() && !fileUrl) return res.status(400).json({ error: "Message text or file required" });
  if (!Number.isFinite(sendAtMs) || sendAtMs <= Date.now()) return res.status(400).json({ error: "sendAt must be a future timestamp" });

  const scheduled = {
    id: uuid(),
    chatId: chat.id,
    from: req.userId,
    text: text?.trim() || "",
    kind: kind || "text",
    fileUrl: fileUrl || null,
    sendAt: sendAtMs,
    createdAt: Date.now(),
  };
  db.data.scheduled ||= [];
  db.data.scheduled.push(scheduled);
  await db.write();
  res.status(201).json(scheduled);
});

// GET /api/chats/:chatId/scheduled — this user's pending scheduled messages for a chat
router.get("/:chatId/scheduled", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  const items = (db.data.scheduled || []).filter((s) => s.chatId === req.params.chatId && s.from === req.userId);
  res.json(items.sort((a, b) => a.sendAt - b.sendAt));
});

export default router;
