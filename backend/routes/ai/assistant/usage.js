import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { getUsage } from "../../../services/ai/assistant/usageService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => res.json(await getUsage(req.userId)));

export default router;
