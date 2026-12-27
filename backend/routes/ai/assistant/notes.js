import { Router } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { listNotes, editNote, deleteNote, draftNoteFromMessages, createNote } from "../../../services/ai/assistant/noteService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => res.json(await listNotes(req.userId, { q: req.query.q })));

// Notes are lower-risk than sending/deleting (spec's confirmation examples focus on
// send/create-event/reminder/delete/payment/privacy) but Chat→Notes is still presented
// as a draft-then-save flow in the UI for consistency — this endpoint returns the draft;
// the frontend's "Save note" button then calls POST / below, which is the actual save.
router.post("/draft", async (req, res) => {
  try {
    const { chatId, messageIds, summarize } = req.body;
    res.json(await draftNoteFromMessages(req.userId, chatId, messageIds, !!summarize));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post("/", async (req, res) => {
  try { res.status(201).json(await createNote(req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.patch("/:id", async (req, res) => {
  try { res.json(await editNote(req.userId, req.params.id, req.body)); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

router.delete("/:id", async (req, res) => {
  const ok = await deleteNote(req.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: "Note not found" });
  res.json({ ok: true });
});

export default router;
