import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { executeVoiceCommand } from "../../services/ai/voiceAssistantService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/voice/command  { transcript }
// The frontend gets `transcript` from the browser's built-in Web Speech API
// (free, no account needed) — see App.jsx's VoiceAssistant component.
router.post("/command", async (req, res) => {
  try {
    const { transcript } = req.body;
    const result = await executeVoiceCommand(transcript, req.userId);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
