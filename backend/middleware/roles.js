import { db } from "../db.js";

// Every function here re-derives the role from the DB record on every call — nothing
// is ever trusted from the request body/params. This is the single place V5's role
// logic lives, so "never trust frontend role info" is enforced structurally, not by
// convention scattered across route files.

export function communityRole(community, userId) {
  if (!community) return null;
  if (community.ownerId === userId) return "owner";
  if (community.admins?.includes(userId)) return "admin";
  if (community.members?.includes(userId)) return "member";
  return null;
}

export function requireCommunityRole(minRole) {
  const rank = { member: 1, admin: 2, owner: 3 };
  return async (req, res, next) => {
    await db.read();
    const community = db.data.communities.find((c) => c.id === req.params.communityId || c.id === req.params.id);
    if (!community) return res.status(404).json({ error: "Community not found" });
    const role = communityRole(community, req.userId);
    if (!role || rank[role] < rank[minRole]) {
      return res.status(403).json({ error: `Requires ${minRole} role or higher` });
    }
    req.community = community;
    req.communityRole = role;
    next();
  };
}

export function channelRole(channel, userId) {
  if (!channel) return null;
  if (channel.ownerId === userId) return "owner";
  if (channel.admins?.includes(userId)) return "admin";
  if (channel.subscribers?.includes(userId)) return "subscriber";
  return null;
}

export function requireChannelRole(minRole) {
  const rank = { subscriber: 1, admin: 2, owner: 3 };
  return async (req, res, next) => {
    await db.read();
    const channel = db.data.channels.find((c) => c.id === req.params.channelId || c.id === req.params.id);
    if (!channel) return res.status(404).json({ error: "Channel not found" });
    const role = channelRole(channel, req.userId);
    if (!role || rank[role] < rank[minRole]) {
      return res.status(403).json({ error: `Requires ${minRole} role or higher` });
    }
    req.channel = channel;
    req.channelRole = role;
    next();
  };
}

export async function businessStaffRole(business, userId) {
  if (!business) return null;
  if (business.ownerId === userId) return "owner";
  // "Business Staff" role: modeled as members of the business's staff list.
  if (business.staffIds?.includes(userId)) return "staff";
  return null;
}

export function requireBusinessOwner() {
  return async (req, res, next) => {
    await db.read();
    const business = db.data.businesses.find((b) => b.id === req.params.businessId || b.id === req.params.id);
    if (!business) return res.status(404).json({ error: "Business not found" });
    if (business.ownerId !== req.userId) return res.status(403).json({ error: "Only the business owner can do this" });
    req.business = business;
    next();
  };
}

export function requireBusinessStaff() {
  return async (req, res, next) => {
    await db.read();
    const business = db.data.businesses.find((b) => b.id === req.params.businessId || b.id === req.params.id);
    if (!business) return res.status(404).json({ error: "Business not found" });
    const role = await businessStaffRole(business, req.userId);
    if (!role) return res.status(403).json({ error: "Not authorized for this business" });
    req.business = business;
    req.businessRole = role;
    next();
  };
}
