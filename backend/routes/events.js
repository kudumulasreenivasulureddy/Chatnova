import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  createEvent, editEvent, deleteEvent, respondToEvent, listMyEvents, getEventDetail,
} from "../services/events/eventService.js";

const router = Router();
router.use(requireAuth);

// GET /api/events — mine (created or invited), soonest first
router.get("/", async (req, res) => res.json(await listMyEvents(req.userId)));

// POST /api/events  { title, description, date, startTime, endTime, location, isOnline, inviteeUserIds, inviteeChatIds }
router.post("/", async (req, res) => {
  try { res.status(201).json(await createEvent(req.app.get("io"), req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:id", async (req, res) => {
  try { res.json(await getEventDetail(req.userId, req.params.id)); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

router.patch("/:id", async (req, res) => {
  try { res.json(await editEvent(req.userId, req.params.id, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.delete("/:id", async (req, res) => {
  try { res.json(await deleteEvent(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// POST /api/events/:id/rsvp  { response: "accept"|"maybe"|"decline" }
router.post("/:id/rsvp", async (req, res) => {
  try { res.json(await respondToEvent(req.userId, req.params.id, req.body.response)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
