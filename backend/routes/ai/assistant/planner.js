import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { planTrip, planEvent } from "../../../services/ai/assistant/plannerService.js";
import { proposeAction } from "../../../services/ai/assistant/confirmationService.js";

const router = Router();
router.use(requireAuth);

router.post("/trip", async (req, res) => {
  try { res.json(await planTrip(req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/event", async (req, res) => {
  try { res.json(await planEvent(req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/ai/assistant/planner/event/save — turns an event plan's schedule into a
// real calendar event via the confirmation gate (reuses the same create_event executor
// as Chat→Calendar — one executor, multiple entry points).
router.post("/event/save", async (req, res) => {
  try {
    const { title, date, startTime } = req.body;
    const action = await proposeAction(req.userId, "create_event", { title, date, startTime }, `Create event: "${title}"`);
    res.json(action);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
