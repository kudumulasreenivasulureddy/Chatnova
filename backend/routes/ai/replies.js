import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { generateReplies, generateAllTones } from "../../services/ai/replyService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/replies/:chatId  { tone: "smart"|"formal"|"friendly"|"short"|"long" }
router.post("/:chatId", async (req, res) => {
  try {
    const result = await generateReplies(req.params.chatId, req.userId, req.body.tone || "smart");
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/ai/replies/:chatId/all — all 5 tones at once, for a reply-suggestion tray in the UI
router.get("/:chatId/all", async (req, res) => {
  try {
    const result = await generateAllTones(req.params.chatId, req.userId);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
