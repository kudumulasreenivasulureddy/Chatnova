import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { detectEventFromMessage } from "../../../services/ai/assistant/calendarDetectionService.js";
import { proposeAction } from "../../../services/ai/assistant/confirmationService.js";
import { db } from "../../../db.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/assistant/calendar/detect  { messageId } — Chat→Calendar (spec section 4)
router.post("/detect", async (req, res) => {
  try {
    await db.read();
    const msg = db.data.messages.find((m) => m.id === req.body.messageId);
    if (!msg) return res.status(404).json({ error: "Message not found" });

    const detected = await detectEventFromMessage(msg.text || "");
    if (!detected) return res.json({ detected: false });

    const action = await proposeAction(req.userId, "create_event", detected, `Create event: "${detected.title}" on ${detected.date}`);
    res.json({ detected: true, action });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
