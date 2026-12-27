import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { analyzeDocument, draftFromDocument } from "../../../services/ai/assistant/documentAssistantService.js";
import { proposeAction } from "../../../services/ai/assistant/confirmationService.js";

const router = Router();
router.use(requireAuth);

// POST /api/ai/assistant/documents/analyze  { fileUrl, operation: summarize|explain|extract|questions }
router.post("/analyze", async (req, res) => {
  try { res.json(await analyzeDocument(req.body.fileUrl, req.body.operation)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/ai/assistant/documents/draft-note  { fileUrl } -> proposes a create_note action
router.post("/draft-note", async (req, res) => {
  try {
    const draft = await draftFromDocument(req.body.fileUrl, "notes");
    const action = await proposeAction(req.userId, "create_note", { title: draft.title, content: draft.content }, `Save note from document: "${draft.title}"`);
    res.json({ draft, action });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/ai/assistant/documents/draft-tasks  { fileUrl } -> proposes create_task per task found
router.post("/draft-tasks", async (req, res) => {
  try {
    const tasks = await draftFromDocument(req.body.fileUrl, "tasks");
    const actions = await Promise.all(tasks.map((t) => proposeAction(req.userId, "create_task", { title: t.title, due: t.due }, `Create task: "${t.title}"`)));
    res.json({ tasks, actions });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
