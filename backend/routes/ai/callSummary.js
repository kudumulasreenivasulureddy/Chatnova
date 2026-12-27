import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { generateCallSummary, getCallSummary } from "../../services/ai/callSummaryService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/call-summary/:callId  { transcript? }
router.post("/:callId", async (req, res) => {
  try {
    const summary = await generateCallSummary(req.params.callId, req.userId, { transcript: req.body.transcript });
    res.status(201).json(summary);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/ai/call-summary/:callId
router.get("/:callId", async (req, res) => {
  const summary = await getCallSummary(req.params.callId);
  if (!summary) return res.status(404).json({ error: "No summary generated yet for this call" });
  res.json(summary);
});

export default router;
