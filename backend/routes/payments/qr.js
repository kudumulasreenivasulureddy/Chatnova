import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { generatePersonalQR, generateRequestQR, decodeQR } from "../../services/payments/qrService.js";

const router = Router();
router.use(requireAuth);

// GET /api/payments/qr/personal — my always-on "pay me" QR
router.get("/personal", async (req, res) => {
  try { res.json(await generatePersonalQR(req.userId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/payments/qr/request  { amount, note } — a QR pre-filled with a specific amount
router.post("/request", async (req, res) => {
  try { res.json(await generateRequestQR(req.userId, req.body.amount, req.body.note)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/payments/qr/decode  { payload } — after scanning, resolve to a real recipient
router.post("/decode", async (req, res) => {
  try { res.json(await decodeQR(req.body.payload)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
