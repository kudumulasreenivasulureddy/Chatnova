import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireCommunityRole } from "../../middleware/roles.js";
import {
  createCommunity, editCommunity, deleteCommunity, joinCommunity, approveJoinRequest,
  leaveCommunity, inviteMembers, setAdmin, removeMember, banMember, addGroupToCommunity,
  toggleMute, listMyCommunities, getCommunityDetail, searchCommunities,
} from "../../services/communities/communityService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => res.json(await listMyCommunities(req.userId)));
router.get("/search", async (req, res) => res.json(await searchCommunities(req.query.q || "", { page: Number(req.query.page) || 1 })));

router.post("/", async (req, res) => {
  try { res.status(201).json(await createCommunity(req.app.get("io"), req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:id", async (req, res) => {
  try { res.json(await getCommunityDetail(req.userId, req.params.id)); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

// Edit/delete authorize inside the service (owner/admin check) since edit rights differ
// by field (e.g. only owner can change visibility) — requireCommunityRole("member") here
// just confirms membership; the service does the finer-grained check.
router.patch("/:id", requireCommunityRole("admin"), async (req, res) => {
  try { res.json(await editCommunity(req.userId, req.params.id, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.delete("/:id", requireCommunityRole("owner"), async (req, res) => {
  try { res.json(await deleteCommunity(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/join", async (req, res) => {
  try { res.json(await joinCommunity(req.app.get("io"), req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/leave", async (req, res) => {
  try { res.json(await leaveCommunity(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/join-requests/:applicantId/approve", requireCommunityRole("admin"), async (req, res) => {
  try { res.json(await approveJoinRequest(req.app.get("io"), req.userId, req.params.id, req.params.applicantId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/invite", requireCommunityRole("member"), async (req, res) => {
  try { res.json(await inviteMembers(req.app.get("io"), req.userId, req.params.id, req.body.userIds || [])); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/admins/:targetUserId", requireCommunityRole("owner"), async (req, res) => {
  try { res.json(await setAdmin(req.userId, req.params.id, req.params.targetUserId, req.body.makeAdmin !== false)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.delete("/:id/members/:targetUserId", requireCommunityRole("admin"), async (req, res) => {
  try { res.json(await removeMember(req.userId, req.params.id, req.params.targetUserId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/members/:targetUserId/ban", requireCommunityRole("admin"), async (req, res) => {
  try { res.json(await banMember(req.userId, req.params.id, req.params.targetUserId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/groups", requireCommunityRole("admin"), async (req, res) => {
  try { res.json(await addGroupToCommunity(req.userId, req.params.id, req.body.chatId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/mute", requireCommunityRole("member"), async (req, res) => {
  res.json(await toggleMute(req.userId, req.params.id));
});

export default router;
