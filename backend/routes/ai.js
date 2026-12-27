import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { complete } from "../services/ai/aiProvider.js";

const router = Router();
router.use(requireAuth);

// Kept for backward compatibility with the original AI chat box in the frontend.
// For the full V3 AI module (summaries, replies, translation, search, reminders,
// voice assistant, call summaries, spam detection, classification, memory), see
// routes/ai/index.js, mounted separately at /api/ai in server.js.
const canned = [
  { keys: ["summarize", "summary"], reply: "Try the dedicated Summarize button in a chat for a real summary of that conversation." },
  { keys: ["reply", "suggest"], reply: "Try the Suggest Reply button in a chat for context-aware suggestions in 5 tones." },
  { keys: ["remind", "reminder"], reply: "Try the Reminders tab — I can detect meetings, birthdays, and deadlines automatically." },
  { keys: ["translate"], reply: "Try the Translate button on any message, or ask me to translate a chat." },
];

// POST /api/ai/ask  { question }
router.post("/ask", async (req, res) => {
  const { question } = req.body;
  if (!question || !question.trim()) return res.status(400).json({ error: "question is required" });

  const aiText = await complete({
    system: "You are a helpful assistant inside a chat app called Chatnova. Be concise.",
    prompt: question,
    maxTokens: 300,
  });

  if (aiText) return res.json({ reply: aiText.trim() });

  const lower = question.toLowerCase();
  const hit = canned.find((c) => c.keys.some((k) => lower.includes(k)));
  const reply = hit ? hit.reply : "I can summarize chats, suggest replies, translate, search, and set reminders — try the dedicated AI tools in a chat, or add an AI API key in backend/.env for open-ended answers.";
  res.json({ reply });
});

export default router;
