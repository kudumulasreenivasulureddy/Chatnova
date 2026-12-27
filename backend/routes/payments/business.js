import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { paymentLimiter } from "../../services/security/rateLimiter.js";
import {
  requestCustomerPayment, listBusinessTransactions, getOrderPaymentStatus, refundCustomer,
} from "../../services/payments/businessPaymentService.js";

const router = Router();
router.use(requireAuth);

// POST /api/payments/business/:businessId/request  { customerUserId, amount, note, orderId, expiry }
router.post("/:businessId/request", paymentLimiter, async (req, res) => {
  try { res.status(201).json(await requestCustomerPayment(req.app.get("io"), req.userId, req.params.businessId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:businessId/transactions", async (req, res) => {
  try { res.json(await listBusinessTransactions(req.userId, req.params.businessId, { status: req.query.status })); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:businessId/orders/:orderId/status", async (req, res) => {
  try { res.json(await getOrderPaymentStatus(req.userId, req.params.businessId, req.params.orderId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/payments/business/:businessId/refund/:transactionId  { amount?, reason }
router.post("/:businessId/refund/:transactionId", async (req, res) => {
  try { res.status(201).json(await refundCustomer(req.userId, req.params.businessId, req.params.transactionId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
