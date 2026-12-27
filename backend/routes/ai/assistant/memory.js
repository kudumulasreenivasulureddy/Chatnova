import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { saveMemory, listMemory, deleteMemory, clearAllMemory } from "../../../services/ai/assistant/optInMemoryService.js";

const router = Router();
router.use(requireAuth);

router.post("/", async (req, res) => {
  try { res.status(201).json(await saveMemory(req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/", async (req, res) => res.json(await listMemory(req.userId)));

router.delete("/:id", async (req, res) => {
  const ok = await deleteMemory(req.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: "Memory not found" });
  res.json({ ok: true });
});

router.delete("/", async (req, res) => res.json(await clearAllMemory(req.userId)));

export default router;
