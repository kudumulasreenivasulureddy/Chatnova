import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { loginPinLimiter } from "../../services/security/rateLimiter.js";
import { setPin, verifyPin, disablePin, setAutoLockMinutes, getAppLockStatus } from "../../services/security/pinService.js";

const router = Router();
router.use(requireAuth);

// GET /api/security/app-lock/status
router.get("/status", async (req, res) => {
  res.json(await getAppLockStatus(req.userId));
});

// POST /api/security/app-lock/set  { pin: "1234" }
router.post("/set", async (req, res) => {
  try {
    res.json(await setPin(req.userId, req.body.pin));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/security/app-lock/verify  { pin }  — rate-limited: brute-force protection
router.post("/verify", loginPinLimiter, async (req, res) => {
  const result = await verifyPin(req.userId, req.body.pin || "");
  if (!result.valid) return res.status(401).json(result);
  res.json(result);
});

// POST /api/security/app-lock/disable  { pin }  — must know the current PIN to turn lock off
router.post("/disable", loginPinLimiter, async (req, res) => {
  const check = await verifyPin(req.userId, req.body.pin || "");
  if (!check.valid) return res.status(401).json({ error: "Incorrect PIN" });
  res.json(await disablePin(req.userId));
});

// PATCH /api/security/app-lock/auto-lock  { minutes }
router.patch("/auto-lock", async (req, res) => {
  try {
    res.json(await setAutoLockMinutes(req.userId, req.body.minutes));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
