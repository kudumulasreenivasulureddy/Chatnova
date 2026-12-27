import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { analyzeMessage, classifyMessage } from "../../services/ai/safetyService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/safety/analyze  { text } — spam/scam score + suspicious links
router.post("/analyze", async (req, res) => {
  res.json(await analyzeMessage(req.body.text || ""));
});

// POST /api/ai/safety/classify  { text } — Personal/Work/Finance/OTP/Shopping/Education
router.post("/classify", async (req, res) => {
  res.json(await classifyMessage(req.body.text || ""));
});

export default router;
