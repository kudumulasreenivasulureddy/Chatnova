import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { assessRisk } from "../../../services/ai/assistant/scamRiskService.js";

const router = Router();
router.use(requireAuth);

router.post("/", async (req, res) => {
  const { text, hasPaymentRequest, hasQrPayload } = req.body;
  res.json(await assessRisk(text || "", { hasPaymentRequest, hasQrPayload }));
});

export default router;
