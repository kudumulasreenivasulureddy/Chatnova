import { db, uuid } from "../../db.js";

// Single notification entry point for the whole app (V5 requirement: "reuse existing
// notification architecture wherever possible"). Every V5 feature that needs to notify
// a user (community invites, channel posts, business messages, events, etc.) calls
// `notify()` here rather than rolling its own persistence/delivery — one system,
// consistent shape, one place to add e.g. push notifications later.

export async function notify(io, userId, { type, title, body, data = {} }) {
  await db.read();
  const notification = {
    id: uuid(), userId, type, title, body, data,
    read: false, createdAt: Date.now(),
  };
  db.data.notifications.push(notification);
  await db.write();

  // Real-time delivery reuses the exact same per-user Socket.IO room pattern already
  // established in server.js (`user:${userId}`) for calls and new-device alerts.
  io?.to(`user:${userId}`).emit("notification:new", notification);
  return notification;
}

export async function notifyMany(io, userIds, payload) {
  return Promise.all([...new Set(userIds)].map((uid) => notify(io, uid, payload)));
}

export async function listNotifications(userId, { unreadOnly = false } = {}) {
  await db.read();
  let list = db.data.notifications.filter((n) => n.userId === userId);
  if (unreadOnly) list = list.filter((n) => !n.read);
  return list.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
}

export async function markRead(userId, notificationId) {
  await db.read();
  const n = db.data.notifications.find((x) => x.id === notificationId && x.userId === userId);
  if (!n) return false;
  n.read = true;
  await db.write();
  return true;
}

export async function markAllRead(userId) {
  await db.read();
  let count = 0;
  db.data.notifications.forEach((n) => { if (n.userId === userId && !n.read) { n.read = true; count++; } });
  await db.write();
  return count;
}
