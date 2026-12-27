import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { paymentLimiter } from "../../services/security/rateLimiter.js";
import { initiatePayment, getPaymentStatus, currentProviderInfo } from "../../services/payments/paymentService.js";

const router = Router();
router.use(requireAuth);

// GET /api/payments/provider-info — lets the frontend show "Test mode" banners etc.
router.get("/provider-info", (req, res) => res.json(currentProviderInfo()));

// POST /api/payments/send
// { receiverId, amount, note, idempotencyKey, simulateOutcome? }
// simulateOutcome is only honored by the mock provider — see MockPaymentProvider.js.
router.post("/send", paymentLimiter, async (req, res) => {
  try {
    const result = await initiatePayment(req.userId, req.body);
    res.status(201).json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/payments/send/:transactionId/status — poll for a "Processing…" screen
router.get("/send/:transactionId/status", async (req, res) => {
  try {
    res.json(await getPaymentStatus(req.userId, req.params.transactionId));
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

export default router;
