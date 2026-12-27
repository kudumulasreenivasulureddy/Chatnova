import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { answerFromMemory } from "../../services/ai/memoryService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/memory  { question: "When is my interview?" }
router.post("/", async (req, res) => {
  try {
    const { question } = req.body;
    if (!question?.trim()) return res.status(400).json({ error: "question is required" });
    res.json(await answerFromMemory(question, req.userId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
