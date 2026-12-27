import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { getConversation, clearConversation, processMessage } from "../../../services/ai/assistant/assistantChatService.js";

const router = Router();
router.use(requireAuth);

// GET /api/ai/assistant/conversation — persistent history for the AI Assistant screen
router.get("/conversation", async (req, res) => {
  res.json(await getConversation(req.userId));
});

// DELETE /api/ai/assistant/conversation — "Clear AI history"
router.delete("/conversation", async (req, res) => {
  res.json(await clearConversation(req.userId));
});

// POST /api/ai/assistant/message  { text, chatId? }
router.post("/message", async (req, res) => {
  try {
    const result = await processMessage(req.app.get("io"), req.userId, req.body.text, { chatId: req.body.chatId });
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
