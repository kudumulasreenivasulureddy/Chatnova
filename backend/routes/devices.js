import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { listSessions, revokeSession, revokeAllOtherSessions, revokeAllSessions } from "../services/sessionService.js";
import { kickUserDevice, kickAllUserSessions } from "../realtime/realtimeServer.js";

const router = Router();
router.use(requireAuth);

// GET /api/devices — list this user's logged-in devices
router.get("/", async (req, res) => {
  const sessions = await listSessions(req.userId);
  res.json(sessions);
});

// DELETE /api/devices/:id — remote logout of a specific device
router.delete("/:id", async (req, res) => {
  const revoked = await revokeSession(req.userId, req.params.id);
  if (!revoked) return res.status(404).json({ error: "Session not found" });
  kickUserDevice(req.userId, revoked.deviceId, "This device was logged out remotely.");
  res.json({ ok: true });
});

// POST /api/devices/logout-others  { deviceId }  — V4: keep only the calling device
router.post("/logout-others", async (req, res) => {
  const { deviceId } = req.body;
  if (!deviceId) return res.status(400).json({ error: "deviceId is required" });
  const removed = await revokeAllOtherSessions(req.userId, deviceId);
  kickAllUserSessions(req.userId, "Logged out from another device.", deviceId);
  res.json({ ok: true, removed });
});

// POST /api/devices/logout-all  — V4: nuke every session (e.g. after a suspected compromise)
router.post("/logout-all", async (req, res) => {
  const removed = await revokeAllSessions(req.userId);
  kickAllUserSessions(req.userId, "Logged out from all devices.");
  res.json({ ok: true, removed });
});

export default router;
