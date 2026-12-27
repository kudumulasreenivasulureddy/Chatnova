import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { listPendingActions, confirmAction, cancelAction } from "../../../services/ai/assistant/confirmationService.js";

const router = Router();
router.use(requireAuth);

// GET /api/ai/assistant/actions — pending confirmations (e.g. after re-opening the app)
router.get("/", async (req, res) => {
  res.json(await listPendingActions(req.userId));
});

// POST /api/ai/assistant/actions/:id/confirm
router.post("/:id/confirm", async (req, res) => {
  try {
    const { action, result } = await confirmAction(req.app.get("io"), req.userId, req.params.id);
    res.json({ action, result });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/ai/assistant/actions/:id/cancel
router.post("/:id/cancel", async (req, res) => {
  try { res.json(await cancelAction(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
