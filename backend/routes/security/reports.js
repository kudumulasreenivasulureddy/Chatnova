import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { createReport, listMyReports } from "../../services/security/reportService.js";

const router = Router();
router.use(requireAuth);

// POST /api/security/reports  { targetType: "user"|"message"|"group", targetId, reason }
router.post("/", async (req, res) => {
  try {
    const report = await createReport(req.userId, req.body);
    res.status(201).json(report);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/security/reports/mine
router.get("/mine", async (req, res) => {
  res.json(await listMyReports(req.userId));
});

export default router;
