import { Router } from "express";
import { db } from "../../db.js";
import { requireAuth } from "../../middleware/auth.js";
import { hideChat, unhideChat } from "../../services/security/hiddenChatService.js";

const router = Router();
router.use(requireAuth);

// POST /api/security/hidden-chats/:chatId/hide
router.post("/:chatId/hide", async (req, res) => {
  try {
    res.json(await hideChat(req.userId, req.params.chatId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/security/hidden-chats/:chatId/unhide
router.post("/:chatId/unhide", async (req, res) => {
  try {
    res.json(await unhideChat(req.userId, req.params.chatId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/security/hidden-chats — list the user's hidden chats.
// NOTE: this endpoint itself requires a valid access token like everything else, but the
// FRONTEND additionally requires a fresh App Lock PIN check before calling it (see
// App.jsx's HiddenChatsScreen) — that's the "require authentication before opening
// hidden chats" behavior from the spec, layered on top of normal auth.
router.get("/", async (req, res) => {
  await db.read();
  const hidden = db.data.chats.filter((c) => c.members.includes(req.userId) && (c.hiddenBy || []).includes(req.userId));
  const result = hidden.map((c) => {
    if (c.type === "group") return { id: c.id, type: "group", name: c.name };
    const otherId = c.members.find((m) => m !== req.userId);
    const other = db.data.users.find((u) => u.id === otherId);
    const safeOther = other ? {
      id: other.id,
      name: other.name,
      username: other.username || null,
      avatarColor: other.avatarColor || "#00A884",
      avatarUrl: other.avatarUrl || null,
      status: other.status || "",
      lastSeen: other.lastSeen || null,
    } : null;
    return { id: c.id, type: "personal", otherUser: safeOther };
  });
  res.json(result);
});

export default router;
