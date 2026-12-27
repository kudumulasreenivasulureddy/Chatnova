import { Router } from "express";
import { db } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { getIceServers } from "../config/webrtc.js";

const router = Router();
router.use(requireAuth);

// GET /api/calls — call history involving me, most recent first
router.get("/", async (req, res) => {
  await db.read();
  db.data.calls ||= [];
  const mine = db.data.calls
    .filter((c) => c.participants.includes(req.userId))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, 50);
  res.json(mine);
});

// GET /api/calls/ice-servers — STUN/TURN config for the frontend's RTCPeerConnection
router.get("/ice-servers", (req, res) => {
  res.json({ iceServers: getIceServers() });
});

export default router;
