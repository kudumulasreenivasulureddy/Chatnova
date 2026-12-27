import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { listAuditLog, clearAuditLog } from "../../../services/ai/assistant/auditService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => {
  res.json(await listAuditLog(req.userId, { page: Number(req.query.page) || 1, limit: Number(req.query.limit) || 50 }));
});

router.delete("/", async (req, res) => res.json(await clearAuditLog(req.userId)));

export default router;
