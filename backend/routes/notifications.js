import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { listNotifications, markRead, markAllRead } from "../services/notifications/notificationService.js";

const router = Router();
router.use(requireAuth);

// GET /api/notifications?unreadOnly=true
router.get("/", async (req, res) => {
  res.json(await listNotifications(req.userId, { unreadOnly: req.query.unreadOnly === "true" }));
});

router.post("/:id/read", async (req, res) => {
  const ok = await markRead(req.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: "Notification not found" });
  res.json({ ok: true });
});

router.post("/read-all", async (req, res) => {
  const count = await markAllRead(req.userId);
  res.json({ ok: true, count });
});

export default router;
