import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { listTransactions, getTransaction, withNames } from "../../services/payments/transactionService.js";

const router = Router();
router.use(requireAuth);

// GET /api/payments/transactions?status=&type=&from=&to=&q=&page=&limit=
router.get("/", async (req, res) => {
  const { status, type, from, to, q, page, limit } = req.query;
  const result = await listTransactions(req.userId, {
    status, type, from, to, q,
    page: Number(page) || 1, limit: Number(limit) || 20,
  });
  res.json({ ...result, results: result.results.map(withNames) });
});

// GET /api/payments/transactions/:id
router.get("/:id", async (req, res) => {
  try { res.json(withNames(await getTransaction(req.userId, req.params.id))); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

export default router;
