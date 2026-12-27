import { Router } from "express";
import { db } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// DELETE /api/scheduled/:id — cancel a scheduled message before it sends
router.delete("/:id", async (req, res) => {
  await db.read();
  const item = db.data.scheduled.find((s) => s.id === req.params.id);
  if (!item || item.from !== req.userId) return res.status(404).json({ error: "Scheduled message not found" });

  db.data.scheduled = db.data.scheduled.filter((s) => s.id !== req.params.id);
  await db.write();
  res.json({ ok: true });
});

export default router;
