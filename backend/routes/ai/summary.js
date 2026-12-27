import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { summarizeChat, dailySummary, weeklySummary } from "../../services/ai/summaryService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/summary/chat/:chatId  { scope: "all" | "unread" }  — also covers group chats (same code path)
router.post("/chat/:chatId", async (req, res) => {
  try {
    const scope = req.body.scope === "unread" ? "unread" : "all";
    const result = await summarizeChat(req.params.chatId, req.userId, scope);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/ai/summary/daily
router.get("/daily", async (req, res) => {
  res.json(await dailySummary(req.userId));
});

// GET /api/ai/summary/weekly
router.get("/weekly", async (req, res) => {
  res.json(await weeklySummary(req.userId));
});

export default router;
