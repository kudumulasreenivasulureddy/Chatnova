import { db, uuid } from "../../db.js";
import { channelRole } from "../../middleware/roles.js";
import { notifyMany } from "../notifications/notificationService.js";

export async function createChannel(ownerId, { name, description, photo, isPublic = true }) {
  if (!name?.trim()) throw new Error("Channel name is required");
  await db.read();
  const channel = {
    id: uuid(), name: name.trim(), description: description || "", photo: photo || null,
    ownerId, admins: [], isPublic: !!isPublic,
    subscribers: [ownerId], bannedSubscriberIds: [], mutedBy: [], createdAt: Date.now(),
  };
  db.data.channels.push(channel);
  await db.write();
  return channel;
}

export async function editChannel(userId, channelId, updates) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  const role = channelRole(channel, userId);
  if (role !== "owner" && role !== "admin") throw new Error("Not authorized");

  const { name, description, photo, isPublic } = updates;
  if (name !== undefined) channel.name = name.trim();
  if (description !== undefined) channel.description = description;
  if (photo !== undefined) channel.photo = photo;
  if (isPublic !== undefined && role === "owner") channel.isPublic = !!isPublic;
  await db.write();
  return channel;
}

export async function deleteChannel(userId, channelId) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  if (channel.ownerId !== userId) throw new Error("Only the owner can delete this channel");

  db.data.channels = db.data.channels.filter((c) => c.id !== channelId);
  db.data.channelPosts = db.data.channelPosts.filter((p) => p.channelId !== channelId);
  await db.write();
  return { ok: true };
}

export async function followChannel(userId, channelId) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  if (channel.bannedSubscriberIds.includes(userId)) throw new Error("You've been removed from this channel");
  if (!channel.subscribers.includes(userId)) channel.subscribers.push(userId);
  await db.write();
  return channel;
}

export async function unfollowChannel(userId, channelId) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  channel.subscribers = channel.subscribers.filter((id) => id !== userId);
  await db.write();
  return { ok: true };
}

export async function removeSubscriber(userId, channelId, targetUserId) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  const role = channelRole(channel, userId);
  if (role !== "owner" && role !== "admin") throw new Error("Not authorized");

  channel.subscribers = channel.subscribers.filter((id) => id !== targetUserId);
  if (!channel.bannedSubscriberIds.includes(targetUserId)) channel.bannedSubscriberIds.push(targetUserId);
  await db.write();
  return channel;
}

export async function toggleMute(userId, channelId) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  if (channel.mutedBy.includes(userId)) channel.mutedBy = channel.mutedBy.filter((id) => id !== userId);
  else channel.mutedBy.push(userId);
  await db.write();
  return { muted: channel.mutedBy.includes(userId) };
}

/* ---------------- Posts ---------------- */

export async function createPost(io, userId, channelId, { kind = "text", text, fileUrl }) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  const role = channelRole(channel, userId);
  if (role !== "owner" && role !== "admin") throw new Error("Only channel admins can post");
  if (!text?.trim() && !fileUrl) throw new Error("Post text or file required");

  const post = {
    id: uuid(), channelId, authorId: userId, kind, text: text?.trim() || "", fileUrl: fileUrl || null,
    reactions: {}, viewedBy: [], commentCount: 0, time: Date.now(),
  };
  db.data.channelPosts.push(post);
  await db.write();

  // V5 notification: "Channel posts" + "Channel mentions" — every subscriber gets a
  // lightweight post notification; a real mention system (@name parsing) would extend
  // this with a targeted subset, left as a straightforward follow-up.
  notifyMany(io, channel.subscribers.filter((id) => id !== userId && !channel.mutedBy.includes(id)), {
    type: "channel:post", title: channel.name, body: text?.trim()?.slice(0, 100) || `New ${kind} post`,
    data: { channelId, postId: post.id },
  }).catch(() => {});

  return post;
}

export async function reactToPost(userId, postId, emoji) {
  await db.read();
  const post = db.data.channelPosts.find((p) => p.id === postId);
  if (!post) throw new Error("Post not found");
  if (post.reactions[userId] === emoji) delete post.reactions[userId];
  else post.reactions[userId] = emoji;
  await db.write();
  return post;
}

export async function commentOnPost(userId, postId, text) {
  await db.read();
  const post = db.data.channelPosts.find((p) => p.id === postId);
  if (!post) throw new Error("Post not found");
  if (!text?.trim()) throw new Error("Comment text required");

  const comment = { id: uuid(), postId, userId, text: text.trim(), time: Date.now() };
  db.data.channelComments.push(comment);
  post.commentCount = (post.commentCount || 0) + 1;
  await db.write();
  return comment;
}

export async function listComments(postId) {
  await db.read();
  return db.data.channelComments.filter((c) => c.postId === postId).sort((a, b) => a.time - b.time);
}

export async function markPostViewed(userId, postId) {
  await db.read();
  const post = db.data.channelPosts.find((p) => p.id === postId);
  if (!post) throw new Error("Post not found");
  if (!post.viewedBy.includes(userId)) { post.viewedBy.push(userId); await db.write(); }
  return { views: post.viewedBy.length };
}

export async function listPosts(channelId, { page = 1, limit = 20 } = {}) {
  await db.read();
  const posts = db.data.channelPosts.filter((p) => p.channelId === channelId).sort((a, b) => b.time - a.time);
  const start = (page - 1) * limit;
  return { posts: posts.slice(start, start + limit), total: posts.length, page, limit };
}

/* ---------------- Analytics ---------------- */

export async function getChannelAnalytics(userId, channelId) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  const role = channelRole(channel, userId);
  if (role !== "owner" && role !== "admin") throw new Error("Not authorized");

  const posts = db.data.channelPosts.filter((p) => p.channelId === channelId);
  const totalViews = posts.reduce((sum, p) => sum + p.viewedBy.length, 0);
  const totalReactions = posts.reduce((sum, p) => sum + Object.keys(p.reactions).length, 0);
  const totalComments = posts.reduce((sum, p) => sum + (p.commentCount || 0), 0);

  return {
    totalFollowers: channel.subscribers.length,
    totalPosts: posts.length,
    totalViews, totalReactions, totalComments,
    engagementRate: posts.length ? Math.round(((totalReactions + totalComments) / posts.length) * 100) / 100 : 0,
    topPosts: [...posts].sort((a, b) => b.viewedBy.length - a.viewedBy.length).slice(0, 5)
      .map((p) => ({ id: p.id, text: p.text?.slice(0, 60), views: p.viewedBy.length, reactions: Object.keys(p.reactions).length })),
  };
}

/* ---------------- Reads ---------------- */

export async function listMyChannels(userId) {
  await db.read();
  return db.data.channels.filter((c) => c.subscribers.includes(userId));
}

export async function getChannelDetail(userId, channelId) {
  await db.read();
  const channel = db.data.channels.find((c) => c.id === channelId);
  if (!channel) throw new Error("Channel not found");
  return { ...channel, subscriberCount: channel.subscribers.length, myRole: channelRole(channel, userId) };
}

export async function searchChannels(query, { page = 1, limit = 20 } = {}) {
  await db.read();
  const q = query.toLowerCase().trim();
  const matches = db.data.channels.filter((c) => c.isPublic && (c.name.toLowerCase().includes(q) || c.description?.toLowerCase().includes(q)));
  const start = (page - 1) * limit;
  return {
    results: matches.slice(start, start + limit).map((c) => ({ id: c.id, name: c.name, description: c.description, photo: c.photo, subscriberCount: c.subscribers.length })),
    total: matches.length, page, limit,
  };
}
