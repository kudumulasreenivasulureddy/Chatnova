import { Router } from "express";
import { db } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { searchCommunities } from "../services/communities/communityService.js";
import { searchChannels } from "../services/channels/channelService.js";
import { searchBusinesses } from "../services/business/businessService.js";
import { searchProducts } from "../services/business/productService.js";

const router = Router();
router.use(requireAuth);

// GET /api/search?q=...&page=1&limit=10
// Fans out to each entity's OWN search function (communities/channels/business/products
// already have their own paginated search — this does not duplicate that logic, it just
// aggregates it into one "search everything" result for a global search bar). Users are
// searched inline here since there's no dedicated user-search service yet.
router.get("/", async (req, res) => {
  const q = (req.query.q || "").trim();
  const page = Number(req.query.page) || 1;
  const limit = Math.min(Number(req.query.limit) || 10, 50);
  if (!q) return res.json({ communities: [], channels: [], businesses: [], products: [], events: [], users: [] });

  await db.read();

  const [communities, channels, businesses, products] = await Promise.all([
    searchCommunities(q, { page, limit }),
    searchChannels(q, { page, limit }),
    searchBusinesses(q, { page, limit }),
    searchProducts(q, { page, limit }),
  ]);

  const lowerQ = q.toLowerCase();
  const users = db.data.users
    .filter((u) => u.id !== req.userId && (
      (u.name || "").toLowerCase().includes(lowerQ) ||
      (u.username || "").toLowerCase().includes(lowerQ)
    ))
    .slice(0, limit)
    .map((u) => ({ id: u.id, name: u.name, username: u.username || null, avatarColor: u.avatarColor, avatarUrl: u.avatarUrl || null }));

  const events = (db.data.events || [])
    .filter((e) => (e.creatorId === req.userId || (e.inviteeUserIds || []).includes(req.userId)) && (e.title || "").toLowerCase().includes(lowerQ))
    .slice(0, limit)
    .map((e) => ({ id: e.id, title: e.title, date: e.date }));

  res.json({ communities, channels, businesses, products, events, users, page, limit });
});

export default router;
