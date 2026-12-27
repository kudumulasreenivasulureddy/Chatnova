import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { blockUser, unblockUser, listBlocked } from "../../services/security/blockService.js";

const router = Router();
router.use(requireAuth);

// POST /api/security/blocking/block  { userId }
router.post("/block", async (req, res) => {
  try {
    res.json(await blockUser(req.userId, req.body.userId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/security/blocking/unblock  { userId }
router.post("/unblock", async (req, res) => {
  res.json(await unblockUser(req.userId, req.body.userId));
});

// GET /api/security/blocking/list
router.get("/list", async (req, res) => {
  res.json(await listBlocked(req.userId));
});

export default router;
