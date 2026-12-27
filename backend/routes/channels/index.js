import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireChannelRole } from "../../middleware/roles.js";
import {
  createChannel, editChannel, deleteChannel, followChannel, unfollowChannel,
  removeSubscriber, toggleMute, createPost, reactToPost, commentOnPost, listComments,
  markPostViewed, listPosts, getChannelAnalytics, listMyChannels, getChannelDetail, searchChannels,
} from "../../services/channels/channelService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => res.json(await listMyChannels(req.userId)));
router.get("/search", async (req, res) => res.json(await searchChannels(req.query.q || "", { page: Number(req.query.page) || 1 })));

router.post("/", async (req, res) => {
  try { res.status(201).json(await createChannel(req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:id", async (req, res) => {
  try { res.json(await getChannelDetail(req.userId, req.params.id)); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

router.patch("/:id", requireChannelRole("admin"), async (req, res) => {
  try { res.json(await editChannel(req.userId, req.params.id, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.delete("/:id", requireChannelRole("owner"), async (req, res) => {
  try { res.json(await deleteChannel(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/follow", async (req, res) => {
  try { res.json(await followChannel(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.post("/:id/unfollow", async (req, res) => {
  try { res.json(await unfollowChannel(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.post("/:id/mute", requireChannelRole("subscriber"), async (req, res) => {
  res.json(await toggleMute(req.userId, req.params.id));
});
router.delete("/:id/subscribers/:targetUserId", requireChannelRole("admin"), async (req, res) => {
  try { res.json(await removeSubscriber(req.userId, req.params.id, req.params.targetUserId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

/* ---------------- Posts ---------------- */

router.get("/:id/posts", async (req, res) => res.json(await listPosts(req.params.id, { page: Number(req.query.page) || 1 })));

router.post("/:id/posts", requireChannelRole("admin"), async (req, res) => {
  try { res.status(201).json(await createPost(req.app.get("io"), req.userId, req.params.id, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/posts/:postId/react", async (req, res) => {
  try { res.json(await reactToPost(req.userId, req.params.postId, req.body.emoji)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.post("/posts/:postId/view", async (req, res) => {
  try { res.json(await markPostViewed(req.userId, req.params.postId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.get("/posts/:postId/comments", async (req, res) => res.json(await listComments(req.params.postId)));
router.post("/posts/:postId/comments", async (req, res) => {
  try { res.status(201).json(await commentOnPost(req.userId, req.params.postId, req.body.text)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:id/analytics", requireChannelRole("admin"), async (req, res) => {
  try { res.json(await getChannelAnalytics(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
