import os from "os";
import { Server } from "socket.io";
import { db, uuid, withDbLock, onDbChange, getChangeFeed, getLatestChangeSeq, REALTIME_COLLECTIONS } from "../db.js";
import { verifyAccessToken } from "../services/sessionService.js";
import { MAX_GROUP_CALL_PARTICIPANTS } from "../config/webrtc.js";
import { generateCallSummary } from "../services/ai/callSummaryService.js";
import { isBlockedEitherWay } from "../services/security/blockService.js";
import { isHiddenFor } from "../services/security/hiddenChatService.js";
import { logger } from "../services/observability/logger.js";

const SERVER_STARTED_AT = Date.now();
const TYPING_TTL_MS = 5000;

let ioRef = null;
let qrNspRef = null;
let dbChangeUnsub = null;
const onlineUsers = new Map(); // userId -> Set<socketId>
const userLastSeen = new Map(); // userId -> timestamp
const socketMeta = new Map(); // socketId -> { userId, deviceId, deviceName, connectedAt }
const typingState = new Map(); // chatId -> Map<userId, Timeout>
const activeCalls = new Map(); // callId -> { chatId, callType, initiator, participants: Set<userId>, startedAt }

function getSocketBucket(socket) {
  if (!socket._rateBuckets) socket._rateBuckets = new Map();
  return socket._rateBuckets;
}

function allowEvent(socket, name, maxPerWindow = 40, windowMs = 10000) {
  const buckets = getSocketBucket(socket);
  const now = Date.now();
  const b = buckets.get(name);
  if (!b || now - b.start > windowMs) {
    buckets.set(name, { count: 1, start: now });
    return true;
  }
  b.count += 1;
  return b.count <= maxPerWindow;
}

export function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const isV4 = net.family === "IPv4" || net.family === 4;
      if (isV4 && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

export function isUserOnline(userId) {
  const set = onlineUsers.get(userId);
  return !!(set && set.size > 0);
}

export function getOnlineUserIds() {
  return Array.from(onlineUsers.keys());
}

export function getLastSeenMap() {
  const out = {};
  for (const [uid, ts] of userLastSeen.entries()) out[uid] = ts;
  return out;
}

export function getRealtimeStats() {
  const devicesByUser = {};
  for (const meta of socketMeta.values()) {
    devicesByUser[meta.userId] = (devicesByUser[meta.userId] || 0) + 1;
  }
  return {
    connectedSockets: socketMeta.size,
    onlineUsersCount: onlineUsers.size,
    onlineUsers: getOnlineUserIds(),
    activeCallsCount: activeCalls.size,
    uptimeSec: Math.round((Date.now() - SERVER_STARTED_AT) / 1000),
    devicesByUser,
    transportMode: process.env.REDIS_URL ? "redis-ready" : "single-node",
  };
}

export function emitToUser(userId, event, payload) {
  if (!ioRef || !userId) return;
  ioRef.to(`user:${userId}`).emit(event, payload);
}

export function emitQrApproved(sessionId, payload) {
  if (!qrNspRef || !sessionId) return;
  qrNspRef.to(`qr:${sessionId}`).emit("qr:approved", payload);
}

export function emitToAll(event, payload) {
  if (!ioRef) return;
  ioRef.emit(event, payload);
}

/**
 * Delivers an event to every member of a chat via their personal rooms (`user:<id>`).
 * This guarantees real-time updates reach:
 *  - users currently inside the chat screen
 *  - users sitting on the Home screen (preview + unread badge updates)
 *  - users with multiple devices/tabs logged in simultaneously
 */
export function emitToChatMembers(chatOrMembers, event, payload) {
  if (!ioRef || !chatOrMembers) return;
  const members = Array.isArray(chatOrMembers) ? chatOrMembers : chatOrMembers.members || [];
  const unique = new Set(members);
  unique.forEach((uid) => {
    ioRef.to(`user:${uid}`).emit(event, payload);
  });
}

export function kickUserDevice(userId, deviceId, reason = "Session revoked from another device") {
  if (!ioRef || !userId || !deviceId) return;
  const room = `device:${userId}:${deviceId}`;
  ioRef.to(room).emit("security:session-revoked", { reason, deviceId });
  ioRef.in(room).disconnectSockets(true);
}

export function kickAllUserSessions(userId, reason = "Logged out from all devices", keepDeviceId = null) {
  if (!ioRef || !userId) return;
  for (const [sid, meta] of socketMeta.entries()) {
    if (meta.userId !== userId) continue;
    if (keepDeviceId && meta.deviceId === keepDeviceId) continue;
    const sock = ioRef.sockets.sockets.get(sid);
    if (sock) {
      sock.emit("security:session-revoked", { reason });
      sock.disconnect(true);
    }
  }
}

function clearTyping(chatId, userId) {
  const roomMap = typingState.get(chatId);
  if (!roomMap) return;
  const timer = roomMap.get(userId);
  if (timer) clearTimeout(timer);
  roomMap.delete(userId);
  if (roomMap.size === 0) typingState.delete(chatId);
}

async function clearAllTypingForUser(userId) {
  for (const [chatId, roomMap] of typingState.entries()) {
    if (roomMap.has(userId)) {
      clearTyping(chatId, userId);
      ioRef?.to(chatId).emit("typing:stop", { userId, chatId });
      await db.read();
      const chat = db.data.chats.find((c) => c.id === chatId);
      if (chat) emitToChatMembers(chat, "typing:stop", { userId, chatId });
    }
  }
}

async function markOnline(userId, socketId) {
  const wasOffline = !isUserOnline(userId);
  if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
  onlineUsers.get(userId).add(socketId);

  if (wasOffline) {
    ioRef.emit("presence:update", { userId, online: true, lastSeen: Date.now() });
    await markPendingMessagesDelivered(userId);
  }
}

async function markOffline(userId, socketId) {
  const set = onlineUsers.get(userId);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) {
    onlineUsers.delete(userId);
    const now = Date.now();
    userLastSeen.set(userId, now);
    ioRef.emit("presence:update", { userId, online: false, lastSeen: now });
    await withDbLock(async () => {
      await db.read();
      const user = db.data.users.find((u) => u.id === userId);
      if (user) {
        user.lastSeen = now;
        await db.write();
      }
    }).catch(() => {});
  }
}

async function markPendingMessagesDelivered(userId) {
  try {
    const updates = [];
    await withDbLock(async () => {
      await db.read();
      const myChatIds = new Set(db.data.chats.filter((c) => c.members.includes(userId)).map((c) => c.id));
      let changed = false;
      for (const m of db.data.messages) {
        if (!myChatIds.has(m.chatId) || m.from === userId) continue;
        m.deliveredTo ||= [];
        if (!m.deliveredTo.includes(userId)) {
          m.deliveredTo.push(userId);
          changed = true;
        }
        if (m.status === "sent") {
          m.status = "delivered";
          changed = true;
          updates.push({ msg: { ...m }, chatId: m.chatId });
        }
      }
      if (changed) await db.write();
    });
    for (const { msg, chatId } of updates) {
      await db.read();
      const chat = db.data.chats.find((c) => c.id === chatId);
      if (chat) emitToChatMembers(chat, "message:update", msg);
    }
  } catch (e) {
    logger.warn("mark_delivered_failed", { userId, error: e?.message });
  }
}

async function maybeAttachRedisAdapter(io) {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return;
  try {
    const [{ createAdapter }, { createClient }] = await Promise.all([
      import("@socket.io/redis-adapter"),
      import("redis"),
    ]);
    const pubClient = createClient({ url: redisUrl });
    const subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    console.log("[realtime] Redis adapter attached for multi-instance scaling");
  } catch (e) {
    console.warn("[realtime] REDIS_URL set but Redis adapter unavailable; falling back to single-node:", e.message);
  }
}

export function createRealtimeServer(httpServer, { allowedOrigins = "*" } = {}) {
  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST"],
      credentials: allowedOrigins !== "*",
    },
    transports: ["websocket", "polling"],
    pingInterval: 15000,
    pingTimeout: 20000,
    maxHttpBufferSize: 1e6,
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: false,
    },
  });

  ioRef = io;
  maybeAttachRedisAdapter(io);

  // Bridge real-time database CDC events into authorized Socket.IO rooms
  if (dbChangeUnsub) dbChangeUnsub();
  dbChangeUnsub = onDbChange(async (evt) => {
    if (!ioRef || evt.collection === "*") return;
    try {
      const payload = {
        seq: evt.seq,
        collection: evt.collection,
        recordId: evt.recordId,
        op: evt.op,
        chatId: evt.chatId || null,
        ownerId: evt.ownerId || null,
        data: evt.data,
        createdAt: evt.createdAt,
      };
      if (evt.collection === "messages" && evt.chatId) {
        await db.read();
        const chat = db.data.chats.find((c) => c.id === evt.chatId);
        if (chat) emitToChatMembers(chat, "db:change", payload);
      } else if (evt.collection === "chats") {
        if (Array.isArray(evt.data?.members)) emitToChatMembers(evt.data, "db:change", payload);
        else ioRef.to(`db:chats`).emit("db:change", payload);
      } else if (["statuses", "users", "communities", "channels", "channelPosts", "businesses", "products"].includes(evt.collection)) {
        ioRef.to(`db:${evt.collection}`).emit("db:change", payload);
      } else if (evt.ownerId) {
        ioRef.to(`user:${evt.ownerId}`).emit("db:change", payload);
      }
    } catch {}
  });

  // Strict JWT authentication on handshake
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("NO_TOKEN"));
    try {
      const payload = verifyAccessToken(token);
      socket.userId = payload.userId;
      socket.deviceId = payload.deviceId || socket.handshake.auth?.deviceId || null;
      socket.deviceName = socket.handshake.auth?.deviceName || "Unknown device";
      next();
    } catch (e) {
      const code = e.name === "TokenExpiredError" ? "TOKEN_EXPIRED" : "TOKEN_INVALID";
      next(new Error(code));
    }
  });

  io.on("connection", (socket) => {
    const { userId, deviceId, deviceName } = socket;
    socketMeta.set(socket.id, { userId, deviceId, deviceName, connectedAt: Date.now() });

    socket.join(`user:${userId}`);
    if (deviceId) socket.join(`device:${userId}:${deviceId}`);

    /* ---------------- Real-time Database Subscriptions ---------------- */
    socket.on("db:subscribe", async ({ collections = [], sinceSeq = 0 } = {}, ack) => {
      if (!allowEvent(socket, "db:sub", 20, 10000)) return;
      const valid = Array.isArray(collections)
        ? collections.filter((c) => REALTIME_COLLECTIONS.includes(c))
        : [];
      valid.forEach((c) => socket.join(`db:${c}`));

      let missed = [];
      if (Number(sinceSeq) > 0) {
        try {
          await db.read();
          const myChatIds = new Set(db.data.chats.filter((c) => c.members.includes(userId)).map((c) => c.id));
          const colSet = valid.length ? new Set(valid) : null;
          missed = getChangeFeed({ sinceSeq: Number(sinceSeq), limit: 100 }).filter((evt) => {
            if (colSet && !colSet.has(evt.collection)) return false;
            if (evt.collection === "messages") return myChatIds.has(evt.chatId);
            if (evt.collection === "chats") return evt.op === "delete" || evt.data?.members?.includes(userId);
            if (["notifications", "tasks", "notes", "contacts"].includes(evt.collection)) return evt.ownerId === userId;
            return true;
          });
        } catch {}
      }

      if (typeof ack === "function") {
        ack({ ok: true, subscribed: valid, latestSeq: getLatestChangeSeq(), missed });
      }
    });

    socket.on("db:unsubscribe", ({ collections = [] } = {}) => {
      if (!Array.isArray(collections)) return;
      collections.forEach((c) => socket.leave(`db:${c}`));
    });

    socket.on("db:sync", async ({ sinceSeq = 0, limit = 100 } = {}, ack) => {
      if (!allowEvent(socket, "db:sync", 20, 10000)) return;
      try {
        await db.read();
        const myChatIds = new Set(db.data.chats.filter((c) => c.members.includes(userId)).map((c) => c.id));
        const events = getChangeFeed({ sinceSeq: Number(sinceSeq), limit }).filter((evt) => {
          if (evt.collection === "messages") return myChatIds.has(evt.chatId);
          if (evt.collection === "chats") return evt.op === "delete" || evt.data?.members?.includes(userId);
          if (["notifications", "tasks", "notes", "contacts"].includes(evt.collection)) return evt.ownerId === userId;
          return true;
        });
        if (typeof ack === "function") ack({ ok: true, latestSeq: getLatestChangeSeq(), events });
      } catch (e) {
        if (typeof ack === "function") ack({ ok: false, error: e.message });
      }
    });

    /* ---------------- Latency & health probe ---------------- */
    // Registered synchronously BEFORE any await so events sent immediately on connect are never dropped.
    socket.on("realtime:ping", (payload, ack) => {
      if (!allowEvent(socket, "ping", 30, 10000)) return;
      const response = { serverTime: Date.now(), clientTs: payload?.clientTs || Date.now() };
      if (typeof ack === "function") ack(response);
      else socket.emit("realtime:pong", response);
    });

    socket.on("presence:get", (ack) => {
      if (typeof ack === "function") {
        ack({ online: getOnlineUserIds(), lastSeen: getLastSeenMap(), serverTime: Date.now() });
      }
    });

    /* ---------------- Reconnect catch-up sync ---------------- */
    socket.on("sync:missed", async ({ since, chatId } = {}, ack) => {
      if (!allowEvent(socket, "sync", 20, 10000)) return;
      try {
        await db.read();
        const myChats = db.data.chats.filter((c) => c.members.includes(userId) && !isHiddenFor(c, userId));
        const allowedChatIds = new Set(myChats.map((c) => c.id));
        const sinceTs = Number(since) || 0;
        const messages = db.data.messages
          .filter((m) => {
            if (!allowedChatIds.has(m.chatId)) return false;
            if (chatId && m.chatId !== chatId) return false;
            return (m.updatedAt || m.time) > sinceTs;
          })
          .sort((a, b) => a.time - b.time)
          .slice(-200);
        if (typeof ack === "function") ack({ ok: true, messages, serverTime: Date.now() });
      } catch (e) {
        if (typeof ack === "function") ack({ ok: false, error: e.message });
      }
    });

    /* ---------------- Authorized chat rooms ---------------- */
    socket.on("chat:join", async (chatId, ack) => {
      if (!chatId || !allowEvent(socket, "chat:join", 40, 10000)) return;
      try {
        await db.read();
        const chat = db.data.chats.find((c) => c.id === chatId);
        if (!chat || !chat.members.includes(userId)) {
          if (typeof ack === "function") ack({ ok: false, error: "Forbidden" });
          return;
        }
        socket.join(chatId);
        if (typeof ack === "function") ack({ ok: true, chatId });
      } catch {
        if (typeof ack === "function") ack({ ok: false, error: "Join failed" });
      }
    });

    socket.on("chat:leave", (chatId) => {
      if (!chatId) return;
      socket.leave(chatId);
      clearTyping(chatId, userId);
    });

    /* ---------------- Typing indicators (privacy + TTL) ---------------- */
    socket.on("typing:start", async (chatId) => {
      if (!chatId || !allowEvent(socket, "typing", 30, 10000)) return;
      await db.read();
      const chat = db.data.chats.find((c) => c.id === chatId);
      if (!chat || !chat.members.includes(userId)) return;
      const me = db.data.users.find((u) => u.id === userId);
      if ((me?.privacySettings?.typingIndicator || "everyone") === "nobody") return;

      if (!typingState.has(chatId)) typingState.set(chatId, new Map());
      const roomMap = typingState.get(chatId);
      if (roomMap.has(userId)) clearTimeout(roomMap.get(userId));
      roomMap.set(userId, setTimeout(() => {
        clearTyping(chatId, userId);
        emitToChatMembers(chat, "typing:stop", { userId, chatId });
      }, TYPING_TTL_MS));

      chat.members.forEach((memberId) => {
        if (memberId !== userId) io.to(`user:${memberId}`).emit("typing:start", { userId, chatId });
      });
    });

    socket.on("typing:stop", async (chatId) => {
      if (!chatId) return;
      clearTyping(chatId, userId);
      await db.read();
      const chat = db.data.chats.find((c) => c.id === chatId);
      if (!chat || !chat.members.includes(userId)) return;
      chat.members.forEach((memberId) => {
        if (memberId !== userId) io.to(`user:${memberId}`).emit("typing:stop", { userId, chatId });
      });
    });

    /* ---------------- Delivery ack ---------------- */
    socket.on("message:delivered", async ({ chatId, messageId } = {}) => {
      if (!chatId || !messageId || !allowEvent(socket, "ack", 60, 10000)) return;
      let updatedMsg = null;
      let targetChat = null;
      await withDbLock(async () => {
        await db.read();
        const chat = db.data.chats.find((c) => c.id === chatId);
        if (!chat || !chat.members.includes(userId)) return;
        const msg = db.data.messages.find((m) => m.id === messageId && m.chatId === chatId);
        if (!msg || msg.from === userId) return;
        msg.deliveredTo ||= [];
        if (!msg.deliveredTo.includes(userId)) msg.deliveredTo.push(userId);
        if (msg.status === "sent") {
          msg.status = "delivered";
          msg.updatedAt = Date.now();
          updatedMsg = { ...msg };
          targetChat = chat;
          await db.write();
        }
      });
      if (updatedMsg && targetChat) emitToChatMembers(targetChat, "message:update", updatedMsg);
    });

    /* ---------------- WebRTC Call signaling ---------------- */
    socket.on("call:invite", async ({ chatId, callType }) => {
      if (!allowEvent(socket, "call", 10, 10000)) return;
      await db.read();
      const chat = db.data.chats.find((c) => c.id === chatId);
      if (!chat || !chat.members.includes(userId)) return;

      const otherMembers = chat.members.filter((m) => m !== userId);
      if (chat.type === "personal") {
        const otherId = otherMembers[0];
        if (await isBlockedEitherWay(userId, otherId)) {
          return socket.emit("call:error", { message: "You can't call this user." });
        }
      }
      if (otherMembers.length + 1 > MAX_GROUP_CALL_PARTICIPANTS) {
        return socket.emit("call:error", {
          message: `Group calls are capped at ${MAX_GROUP_CALL_PARTICIPANTS} participants (mesh P2P limit).`,
        });
      }

      const callId = uuid();
      activeCalls.set(callId, {
        chatId,
        callType: callType === "video" ? "video" : "voice",
        initiator: userId,
        participants: new Set([userId]),
        allParticipants: new Set([userId]),
        startedAt: Date.now(),
      });
      socket.join(`call:${callId}`);

      const caller = db.data.users.find((u) => u.id === userId);
      otherMembers.forEach((memberId) => {
        io.to(`user:${memberId}`).emit("call:incoming", {
          callId, chatId, callType: callType === "video" ? "video" : "voice",
          fromUserId: userId, fromName: caller?.name || "Unknown",
          isGroup: chat.type === "group", groupName: chat.name,
        });
      });
      socket.emit("call:ringing", { callId });
    });

    socket.on("call:accept", async ({ callId }) => {
      const call = activeCalls.get(callId);
      if (!call) return socket.emit("call:error", { message: "Call no longer active" });
      await db.read();
      const chat = db.data.chats.find((c) => c.id === call.chatId);
      if (!chat || !chat.members.includes(userId)) return socket.emit("call:error", { message: "Not authorized for this call" });

      const existingParticipants = Array.from(call.participants);
      call.participants.add(userId);
      call.allParticipants.add(userId);
      socket.join(`call:${callId}`);

      socket.emit("call:joined", { callId, callType: call.callType, participants: existingParticipants });
      socket.to(`call:${callId}`).emit("call:participant-joined", { callId, userId });
    });

    socket.on("call:reject", ({ callId }) => {
      const call = activeCalls.get(callId);
      if (!call) return;
      io.to(`user:${call.initiator}`).emit("call:rejected", { callId, userId });
    });

    socket.on("call:end", async ({ callId }) => {
      const call = activeCalls.get(callId);
      if (!call) return;
      call.participants.delete(userId);
      socket.leave(`call:${callId}`);
      socket.to(`call:${callId}`).emit("call:participant-left", { callId, userId });

      if (call.participants.size === 0) {
        activeCalls.delete(callId);
        await withDbLock(async () => {
          await db.read();
          db.data.calls ||= [];
          db.data.calls.push({
            id: callId, chatId: call.chatId, callType: call.callType,
            participants: Array.from(call.allParticipants),
            startedAt: call.startedAt, endedAt: Date.now(),
            durationSec: Math.round((Date.now() - call.startedAt) / 1000),
          });
          await db.write();
        });
        generateCallSummary(callId, call.initiator, {}).catch((e) =>
          console.error("[AI call summary] failed:", e.message)
        );
      }
    });

    socket.on("webrtc:offer", ({ callId, toUserId, sdp }) => {
      if (!activeCalls.get(callId)?.participants.has(userId)) return;
      io.to(`user:${toUserId}`).emit("webrtc:offer", { callId, fromUserId: userId, sdp });
    });
    socket.on("webrtc:answer", ({ callId, toUserId, sdp }) => {
      if (!activeCalls.get(callId)?.participants.has(userId)) return;
      io.to(`user:${toUserId}`).emit("webrtc:answer", { callId, fromUserId: userId, sdp });
    });
    socket.on("webrtc:ice-candidate", ({ callId, toUserId, candidate }) => {
      if (!activeCalls.get(callId)?.participants.has(userId)) return;
      io.to(`user:${toUserId}`).emit("webrtc:ice-candidate", { callId, fromUserId: userId, candidate });
    });
    socket.on("call:screenshare-start", ({ callId }) => {
      if (!activeCalls.get(callId)?.participants.has(userId)) return;
      socket.to(`call:${callId}`).emit("call:screenshare-start", { callId, userId });
    });
    socket.on("call:screenshare-stop", ({ callId }) => {
      if (!activeCalls.get(callId)?.participants.has(userId)) return;
      socket.to(`call:${callId}`).emit("call:screenshare-stop", { callId, userId });
    });

    /* ---------------- Disconnect cleanup ---------------- */
    socket.on("disconnect", async (reason) => {
      socketMeta.delete(socket.id);
      await clearAllTypingForUser(userId);
      await markOffline(userId, socket.id);

      const remaining = onlineUsers.get(userId)?.size || 0;
      io.to(`user:${userId}`).emit("devices:online-count", { count: remaining });

      for (const [callId, call] of activeCalls.entries()) {
        if (call.participants.has(userId)) {
          call.participants.delete(userId);
          io.to(`call:${callId}`).emit("call:participant-left", { callId, userId });
          if (call.participants.size === 0) activeCalls.delete(callId);
        }
      }
      console.log(`[realtime] disconnected user=${userId} reason=${reason} sockets=${socketMeta.size}`);
    });

    // Hydrate presence snapshot & mark online asynchronously (after all listeners are attached)
    (async () => {
      try {
        await db.read();
        for (const u of db.data.users) {
          if (u.lastSeen && !userLastSeen.has(u.id)) userLastSeen.set(u.id, u.lastSeen);
        }
      } catch {}

      if (!socket.connected) return;
      socket.emit("presence:snapshot", {
        online: getOnlineUserIds().concat(isUserOnline(userId) ? [] : [userId]),
        lastSeen: getLastSeenMap(),
        serverTime: Date.now(),
        stats: { onlineUsersCount: onlineUsers.size + (isUserOnline(userId) ? 0 : 1), connectedSockets: socketMeta.size },
      });

      if (!socket.connected) return;
      await markOnline(userId, socket.id);
      console.log(`[realtime] connected user=${userId} device="${deviceName}" sockets=${socketMeta.size}`);
      logger.info("socket_connected", { userId, deviceId, deviceName, connectedSockets: socketMeta.size });

      const mySocketCount = onlineUsers.get(userId)?.size || 1;
      io.to(`user:${userId}`).emit("devices:online-count", { count: mySocketCount });
    })().catch(() => {});
  });

  // Dedicated unauthenticated namespace strictly for WhatsApp-style QR device linking.
  // Isolated from authenticated chat/DB events — sockets can only watch their random sessionId room.
  const qrNsp = io.of("/qr");
  qrNspRef = qrNsp;
  qrNsp.on("connection", (socket) => {
    socket.on("qr:watch", ({ sessionId } = {}) => {
      const id = String(sessionId || "").trim();
      if (!/^[a-zA-Z0-9_-]{12,64}$/.test(id)) return;
      socket.join(`qr:${id}`);
    });
  });

  return io;
}

export async function gracefulShutdownRealtime() {
  if (dbChangeUnsub) { dbChangeUnsub(); dbChangeUnsub = null; }
  if (!ioRef) return;
  ioRef.emit("server:restarting", { message: "Server is restarting — reconnecting automatically…" });
  await new Promise((resolve) => ioRef.close(() => resolve()));
}
