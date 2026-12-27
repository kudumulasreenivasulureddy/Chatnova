import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { getPreferences, updatePreferences } from "../../../services/ai/assistant/contextPermissionService.js";
import { isAIConfigured, activeProvider } from "../../../services/ai/aiProvider.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => {
  try {
    res.json(await getPreferences(req.userId));
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

router.patch("/", async (req, res) => {
  try { res.json(await updatePreferences(req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// GET /api/ai/assistant/preferences/provider — surfaces which AI provider is active
// (never the key itself — spec section 19/20: never expose provider keys to the frontend).
router.get("/provider", (req, res) => {
  res.json({ configured: isAIConfigured(), provider: activeProvider() });
});

export default router;
