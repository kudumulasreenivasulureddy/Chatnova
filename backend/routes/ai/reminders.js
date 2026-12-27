import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { detectReminders, createReminder, listReminders, dismissReminder } from "../../services/ai/reminderService.js";

const router = Router();
router.use(requireAuth);

// GET /api/ai/reminders/detect/:chatId — scan a chat for reminder-worthy messages (candidates only, nothing saved)
router.get("/detect/:chatId", async (req, res) => {
  try {
    res.json(await detectReminders(req.params.chatId, req.userId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/ai/reminders — confirm a candidate (or a voice-assistant draft) and save it
// { chatId?, messageId?, type, title, date }
router.post("/", async (req, res) => {
  try {
    const { chatId, messageId, type, title, date } = req.body;
    if (!title || !date) return res.status(400).json({ error: "title and date are required" });
    const reminder = await createReminder(req.userId, { chatId, messageId, type: type || "general", title, date });
    res.status(201).json(reminder);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/ai/reminders — list mine, soonest first
router.get("/", async (req, res) => {
  res.json(await listReminders(req.userId));
});

// DELETE /api/ai/reminders/:id
router.delete("/:id", async (req, res) => {
  const ok = await dismissReminder(req.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: "Reminder not found" });
  res.json({ ok: true });
});

export default router;
