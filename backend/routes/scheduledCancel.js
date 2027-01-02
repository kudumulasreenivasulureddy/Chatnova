import { Router } from "express";
import { db, withDbLock } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// DELETE /api/scheduled/:id — cancel a scheduled message before it sends
router.delete("/:id", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    db.data.scheduled ||= [];
    const item = db.data.scheduled.find((s) => s.id === req.params.id);
    if (!item || item.from !== req.userId) return { status: 404, error: "Scheduled message not found" };

    db.data.scheduled = db.data.scheduled.filter((s) => s.id !== req.params.id);
    await db.write();
    return { status: 200 };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  res.json({ ok: true });
});

export default router;
