import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { naturalLanguageSearch } from "../../services/ai/searchService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/search  { query: "Show Ravi's PDF" }
router.post("/", async (req, res) => {
  try {
    const { query } = req.body;
    if (!query?.trim()) return res.status(400).json({ error: "query is required" });
    res.json(await naturalLanguageSearch(query, req.userId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
