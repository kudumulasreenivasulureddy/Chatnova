import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { paymentLimiter } from "../../services/security/rateLimiter.js";
import { createRequest, listRequests, cancelRequest, rejectRequest, payRequest } from "../../services/payments/requestService.js";

const router = Router();
router.use(requireAuth);

// POST /api/payments/requests  { payerId, amount, note, expiry }
router.post("/", paymentLimiter, async (req, res) => {
  try { res.status(201).json(await createRequest(req.app.get("io"), req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// GET /api/payments/requests?direction=sent|received
router.get("/", async (req, res) => {
  res.json(await listRequests(req.userId, { direction: req.query.direction }));
});

router.post("/:id/cancel", async (req, res) => {
  try { res.json(await cancelRequest(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/reject", async (req, res) => {
  try { res.json(await rejectRequest(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/payments/requests/:id/pay  { idempotencyKey, simulateOutcome? }
router.post("/:id/pay", paymentLimiter, async (req, res) => {
  try { res.status(201).json(await payRequest(req.app.get("io"), req.userId, req.params.id, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
