import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { translateText, translateChat, translateVoiceTranscript, detectLanguage } from "../../services/ai/translationService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/translate  { text, targetLang }
router.post("/", async (req, res) => {
  try {
    const { text, targetLang } = req.body;
    if (!targetLang) return res.status(400).json({ error: "targetLang is required" });
    res.json(await translateText(text, targetLang));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/ai/translate/detect  { text }  — auto-detect language only
router.post("/detect", (req, res) => {
  res.json({ language: detectLanguage(req.body.text || "") });
});

// POST /api/ai/translate/chat/:chatId  { targetLang }
router.post("/chat/:chatId", async (req, res) => {
  try {
    const { targetLang } = req.body;
    if (!targetLang) return res.status(400).json({ error: "targetLang is required" });
    res.json(await translateChat(req.params.chatId, req.userId, targetLang));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/ai/translate/voice  { transcript, targetLang }
router.post("/voice", async (req, res) => {
  try {
    const { transcript, targetLang } = req.body;
    if (!targetLang) return res.status(400).json({ error: "targetLang is required" });
    res.json(await translateVoiceTranscript(transcript, targetLang));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
