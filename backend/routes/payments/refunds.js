import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requestRefund, listRefunds } from "../../services/payments/refundService.js";

const router = Router();
router.use(requireAuth);

// POST /api/payments/refunds/:transactionId  { amount?, reason }
// amount omitted -> full refund; provided -> partial (only where the provider supports it).
router.post("/:transactionId", async (req, res) => {
  try { res.status(201).json(await requestRefund(req.userId, req.params.transactionId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:transactionId", async (req, res) => {
  try { res.json(await listRefunds(req.userId, req.params.transactionId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
