import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { setDisappearing } from "../../services/security/disappearingService.js";

const router = Router();
router.use(requireAuth);

// PATCH /api/security/disappearing/:chatId  { preset: "off"|"24h"|"7d"|"30d" } or { preset: <ms number> }
router.patch("/:chatId", async (req, res) => {
  try {
    res.json(await setDisappearing(req.userId, req.params.chatId, req.body.preset));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
