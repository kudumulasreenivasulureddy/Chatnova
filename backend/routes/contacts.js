import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { addContact, deleteContact, listContacts, startChatWithContact } from "../services/contactsService.js";
import { emitToChatMembers } from "../realtime/realtimeServer.js";

const router = Router();
router.use(requireAuth);

// GET /api/contacts — { onApp: [...], notOnApp: [...] }
router.get("/", async (req, res) => {
  try { res.json(await listContacts(req.userId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/contacts  { name, phone }
router.post("/", async (req, res) => {
  try { res.status(201).json(await addContact(req.userId, req.body || {})); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.delete("/:id", async (req, res) => {
  try { await deleteContact(req.userId, req.params.id); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/contacts/:id/start-chat — get-or-create the 1:1 chat, only works once the
// contact has actually signed up (matched by phone number).
router.post("/:id/start-chat", async (req, res) => {
  try {
    const result = await startChatWithContact(req.userId, req.params.id);
    if (result.created && result.members) emitToChatMembers(result.members, "chat:new", { id: result.chatId });
    res.json({ chatId: result.chatId });
  }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
