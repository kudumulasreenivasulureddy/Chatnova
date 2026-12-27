import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { paymentLimiter } from "../../services/security/rateLimiter.js";
import { createSplitBill, listMySplitBills, getSplitBill, paySplitShare, sendReminder } from "../../services/payments/splitBillService.js";

const router = Router();
router.use(requireAuth);

// POST /api/payments/split-bills  { title, totalAmount, participantUserIds, splitType, customAmounts }
router.post("/", paymentLimiter, async (req, res) => {
  try { res.status(201).json(await createSplitBill(req.app.get("io"), req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/", async (req, res) => res.json(await listMySplitBills(req.userId)));

router.get("/:id", async (req, res) => {
  try { res.json(await getSplitBill(req.userId, req.params.id)); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

// POST /api/payments/split-bills/:id/pay  { idempotencyKey, simulateOutcome? }
router.post("/:id/pay", paymentLimiter, async (req, res) => {
  try { res.status(201).json(await paySplitShare(req.app.get("io"), req.userId, req.params.id, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/payments/split-bills/:id/remind/:targetUserId
router.post("/:id/remind/:targetUserId", async (req, res) => {
  try { res.json(await sendReminder(req.app.get("io"), req.userId, req.params.id, req.params.targetUserId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
