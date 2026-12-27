import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { isAIConfigured, activeProvider } from "../../services/ai/aiProvider.js";

import summaryRoutes from "./summary.js";
import repliesRoutes from "./replies.js";
import translateRoutes from "./translate.js";
import searchRoutes from "./search.js";
import remindersRoutes from "./reminders.js";
import voiceRoutes from "./voice.js";
import callSummaryRoutes from "./callSummary.js";
import safetyRoutes from "./safety.js";
import memoryRoutes from "./memory.js";
import assistantRoutes from "./assistant/index.js";

const router = Router();

// GET /api/ai/status — lets the frontend show "AI: rule-based" vs "AI: powered by Claude" etc.
router.get("/status", requireAuth, (req, res) => {
  res.json({ configured: isAIConfigured(), provider: activeProvider() });
});

router.use("/summary", summaryRoutes);
router.use("/replies", repliesRoutes);
router.use("/translate", translateRoutes);
router.use("/search", searchRoutes);
router.use("/reminders", remindersRoutes);
router.use("/voice", voiceRoutes);
router.use("/call-summary", callSummaryRoutes);
router.use("/safety", safetyRoutes);
router.use("/memory", memoryRoutes);
router.use("/assistant", assistantRoutes); // V7: dedicated AI Assistant, confirmations, tasks, notes, audit, usage, preferences, documents, planner, daily summary, calendar detection, risk assessment

export default router;
