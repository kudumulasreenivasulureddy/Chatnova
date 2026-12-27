import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { generateDailySummary } from "../../../services/ai/assistant/dailySummaryService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => {
  try { res.json(await generateDailySummary(req.userId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
