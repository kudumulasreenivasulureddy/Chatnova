import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { listTasks, toggleTask, deleteTask, detectTaskFromMessage } from "../../../services/ai/assistant/taskService.js";
import { proposeAction } from "../../../services/ai/assistant/confirmationService.js";
import { db } from "../../../db.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => {
  const done = req.query.done === undefined ? undefined : req.query.done === "true";
  res.json(await listTasks(req.userId, { done }));
});

// POST /api/ai/assistant/tasks/detect  { messageId } — Chat→Task (spec section 5)
// Returns a PROPOSED action, not a saved task — frontend shows [Cancel] [Create Task].
router.post("/detect", async (req, res) => {
  try {
    await db.read();
    const msg = db.data.messages.find((m) => m.id === req.body.messageId);
    if (!msg) return res.status(404).json({ error: "Message not found" });

    const detected = await detectTaskFromMessage(msg.text || "");
    if (!detected) return res.json({ detected: false });

    const action = await proposeAction(req.userId, "create_task",
      { title: detected.title, due: detected.due, sourceMessageId: msg.id, sourceChatId: msg.chatId },
      `Create task: "${detected.title}"`);
    res.json({ detected: true, action });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post("/:id/toggle", async (req, res) => {
  try { res.json(await toggleTask(req.userId, req.params.id)); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

router.delete("/:id", async (req, res) => {
  const ok = await deleteTask(req.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: "Task not found" });
  res.json({ ok: true });
});

export default router;
