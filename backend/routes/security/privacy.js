import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { getPrivacySettings, updatePrivacySettings } from "../../services/security/privacyService.js";
import { getPrivacyDashboard } from "../../services/security/privacyDashboardService.js";

const router = Router();
router.use(requireAuth);

// GET /api/security/privacy/settings
router.get("/settings", async (req, res) => {
  res.json(await getPrivacySettings(req.userId));
});

// PATCH /api/security/privacy/settings  { lastSeen?, onlineStatus?, ..., each: "everyone"|"contacts"|"nobody" }
router.patch("/settings", async (req, res) => {
  res.json(await updatePrivacySettings(req.userId, req.body));
});

// GET /api/security/privacy/dashboard — the full Privacy Dashboard payload
router.get("/dashboard", async (req, res) => {
  try {
    res.json(await getPrivacyDashboard(req.userId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
