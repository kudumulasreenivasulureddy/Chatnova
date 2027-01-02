import { Router } from "express";
import { db, uuid, withDbLock } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { analyzeMessage, classifyMessage } from "../services/ai/safetyService.js";
import { isHiddenFor } from "../services/security/hiddenChatService.js";
import { isBlockedEitherWay } from "../services/security/blockService.js";
import { canSee } from "../services/security/privacyService.js";
import { computeExpiresAt } from "../services/security/disappearingService.js";
import { emitToChatMembers, emitToUser, isUserOnline } from "../realtime/realtimeServer.js";
import { getSmsConfig, getAppPublicUrl, sendInviteSms } from "../services/smsService.js";

const router = Router();
router.use(requireAuth);

function csvCell(val) {
  let s = val == null ? "" : String(val);
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    username: u.username || null,
    avatarColor: u.avatarColor || "#00A884",
    avatarUrl: u.avatarUrl || null,
    status: u.status || "",
    lastSeen: u.lastSeen || null,
  };
}

function chatSummary(chat, userId) {
  const chatMessages = db.data.messages
    .filter((m) => m.chatId === chat.id)
    .sort((a, b) => a.time - b.time);
  const lastMessage = chatMessages[chatMessages.length - 1] || null;
  const unread = chatMessages.filter((m) => m.from !== userId && m.status !== "seen" && !(m.seenBy || []).includes(userId)).length;
  const lastSender = lastMessage ? db.data.users.find((u) => u.id === lastMessage.from) : null;

  const base = {
    isSecret: !!chat.isSecret,
    disappearing: chat.disappearing || { enabled: false, durationMs: null },
    pinnedMessageId: chat.pinnedMessageId || null,
    wallpaper: chat.wallpaper || null,
    createdAt: chat.createdAt || 0,
    lastMessageSenderName: lastSender?.name || null,
  };
  if (chat.type === "group") {
    const memberNames = chat.members
      .map((id) => db.data.users.find((u) => u.id === id)?.name)
      .filter(Boolean);
    return { id: chat.id, type: "group", name: chat.name, description: chat.description || "", adminIds: Array.isArray(chat.adminIds) && chat.adminIds.length ? chat.adminIds : [chat.members[0]], memberCount: chat.members.length, memberNames, lastMessage, unread, inviteCode: chat.inviteCode || null, ...base };
  }
  const otherId = chat.members.find((m) => m !== userId);
  const otherUser = publicUser(db.data.users.find((u) => u.id === otherId));
  return { id: chat.id, type: "personal", otherUser, lastMessage, unread, ...base };
}

// GET /api/chats — excludes hidden chats, sorted newest activity first
router.get("/", async (req, res) => {
  await db.read();
  const myChats = db.data.chats.filter((c) => c.members.includes(req.userId) && !isHiddenFor(c, req.userId));
  const summaries = myChats
    .map((c) => chatSummary(c, req.userId))
    .sort((a, b) => (b.lastMessage?.time || b.createdAt || 0) - (a.lastMessage?.time || a.createdAt || 0));
  res.json(summaries);
});

function normalizePhoneDigits(raw) {
  return String(raw || "").replace(/\D/g, "").slice(-10);
}

// POST /api/chats/connect-by-phone  { phone, name? }
// WhatsApp-style flow:
//  - If the friend already has a Chatnova account -> immediately get/create the 1:1 chat.
//  - If not -> save them to the caller's contacts and return invite metadata so the UI can
//    send a deep-link (?connect=<myPhone>&from=<myName>) via SMS/WhatsApp/Instagram/Share.
router.post("/connect-by-phone", async (req, res) => {
  await db.read();
  const cleanPhone = normalizePhoneDigits(req.body?.phone);
  const cleanName = String(req.body?.name || "").trim();
  if (cleanPhone.length !== 10) {
    return res.status(400).json({ error: "Enter a valid 10-digit phone number" });
  }

  const me = db.data.users.find((u) => u.id === req.userId);
  if (me && me.phone === cleanPhone) {
    return res.status(400).json({ error: "That's your own phone number" });
  }

  // Save/update in caller's contacts automatically
  db.data.contacts ||= [];
  let contact = db.data.contacts.find((c) => c.ownerId === req.userId && c.phone === cleanPhone);
  if (!contact) {
    contact = {
      id: uuid(),
      ownerId: req.userId,
      name: cleanName || `Friend ${cleanPhone.slice(-4)}`,
      phone: cleanPhone,
      createdAt: Date.now(),
    };
    db.data.contacts.push(contact);
  } else if (cleanName) {
    contact.name = cleanName;
  }

  const friend = db.data.users.find((u) => u.phone === cleanPhone && u.id !== req.userId);
  if (!friend) {
    await db.write();
    const smsCfg = getSmsConfig();
    const publicBase = getAppPublicUrl();
    const inviterPhone = me?.phone || "";
    const inviterName = me?.name || "A friend";
    const inviteOrigin = req.body?.inviteOrigin || publicBase || "";
    const inviteUrl = inviteOrigin
      ? `${String(inviteOrigin).replace(/\/+$/, "")}/?${new URLSearchParams({ connect: inviterPhone, from: inviterName }).toString()}`
      : "";

    let smsResult = { sent: false, mode: "manual", provider: smsCfg.provider };
    if (req.body?.sendSms && smsCfg.configured && inviteUrl) {
      try {
        smsResult = await sendInviteSms(cleanPhone, { inviterName, inviteUrl });
      } catch (e) {
        smsResult = { sent: false, mode: "error", provider: smsCfg.provider, error: e.message };
      }
    }

    return res.json({
      status: "invite_required",
      phone: cleanPhone,
      savedName: contact.name,
      contactId: contact.id,
      inviterPhone,
      inviterName,
      inviteUrl,
      smsConfigured: smsCfg.configured,
      smsProvider: smsCfg.provider,
      smsSent: smsResult.sent,
      smsError: smsResult.error || null,
      appPublicUrl: publicBase,
    });
  }

  if (await isBlockedEitherWay(req.userId, friend.id)) {
    return res.status(403).json({ error: "You can't message this user" });
  }
  if (!canSee(req.userId, friend.id, "whoCanMessage")) {
    return res.status(403).json({ error: "This user isn't accepting messages from you" });
  }

  let chat = db.data.chats.find(
    (c) => c.type === "personal" && c.members.includes(req.userId) && c.members.includes(friend.id)
  );
  let created = false;
  if (chat) {
    if (Array.isArray(chat.hiddenBy) && chat.hiddenBy.includes(req.userId)) {
      chat.hiddenBy = chat.hiddenBy.filter((id) => id !== req.userId);
    }
  } else {
    chat = {
      id: uuid(),
      type: "personal",
      members: [req.userId, friend.id],
      createdAt: Date.now(),
      hiddenBy: [],
      isSecret: false,
      disappearing: { enabled: false, durationMs: null },
      pinnedMessageId: null,
      wallpaper: null,
    };
    db.data.chats.push(chat);
    created = true;
  }
  await db.write();

  const summaryMe = chatSummary(chat, req.userId);
  if (created) {
    emitToUser(req.userId, "chat:new", summaryMe);
    emitToUser(friend.id, "chat:new", chatSummary(chat, friend.id));
  }
  res.json({ status: "connected", created, chat: summaryMe, user: { id: friend.id, name: friend.name, phone: friend.phone } });
});

// POST /api/chats/personal  { otherUserId } — get-or-create a 1:1 chat with any registered user
router.post("/personal", async (req, res) => {
  await db.read();
  const { otherUserId } = req.body || {};
  if (!otherUserId || otherUserId === req.userId) {
    return res.status(400).json({ error: "Valid otherUserId required" });
  }
  const other = db.data.users.find((u) => u.id === otherUserId);
  if (!other) return res.status(404).json({ error: "User not found" });

  if (await isBlockedEitherWay(req.userId, otherUserId)) {
    return res.status(403).json({ error: "You can't message this user" });
  }
  if (!canSee(req.userId, otherUserId, "whoCanMessage")) {
    return res.status(403).json({ error: "This user isn't accepting messages from you" });
  }

  let chat = db.data.chats.find(
    (c) => c.type === "personal" && c.members.includes(req.userId) && c.members.includes(otherUserId)
  );
  if (chat) {
    // Unhide if this user previously hid it
    if (Array.isArray(chat.hiddenBy) && chat.hiddenBy.includes(req.userId)) {
      chat.hiddenBy = chat.hiddenBy.filter((id) => id !== req.userId);
      await db.write();
    }
    return res.json(chatSummary(chat, req.userId));
  }

  chat = {
    id: uuid(),
    type: "personal",
    members: [req.userId, otherUserId],
    createdAt: Date.now(),
    hiddenBy: [],
    isSecret: false,
    disappearing: { enabled: false, durationMs: null },
    pinnedMessageId: null,
    wallpaper: null,
  };
  db.data.chats.push(chat);
  await db.write();

  emitToUser(req.userId, "chat:new", chatSummary(chat, req.userId));
  emitToUser(otherUserId, "chat:new", chatSummary(chat, otherUserId));
  res.status(201).json(chatSummary(chat, req.userId));
});

// POST /api/chats/group  { name, memberIds: [], isSecret? }
// V4: honors each invitee's "whoCanAddToGroups" privacy setting and drops blocked pairs.
router.post("/group", async (req, res) => {
  await db.read();
  const { name, memberIds = [], isSecret } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: "Group name required" });

  const allowedMembers = [];
  for (const id of memberIds) {
    if (await isBlockedEitherWay(req.userId, id)) continue;
    if (!canSee(req.userId, id, "whoCanAddToGroups")) continue;
    allowedMembers.push(id);
  }

  const members = Array.from(new Set([req.userId, ...allowedMembers]));
  const group = {
    id: uuid(), type: "group", name: name.trim(), description: "", adminIds: [req.userId], members, createdAt: Date.now(),
    hiddenBy: [], isSecret: !!isSecret, disappearing: { enabled: false, durationMs: null },
    inviteCode: uuid().slice(0, 8), pinnedMessageId: null, wallpaper: null,
  };
  db.data.chats.push(group);
  await db.write();
  members.forEach((uid) => emitToUser(uid, "chat:new", chatSummary(group, uid)));
  res.status(201).json({ ...chatSummary(group, req.userId), skippedMembers: memberIds.length - allowedMembers.length });
});

// GET /api/chats/:id — full detail (members resolved) — used for group headers
router.get("/:id", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.id);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  const members = chat.members.map((id) => publicUser(db.data.users.find((u) => u.id === id))).filter(Boolean);
  res.json({ ...chatSummary(chat, req.userId), members });
});

// GET /api/chats/:id/export?format=csv|json — export chat transcript safely
router.get("/:id/export", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.id);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  const usersById = new Map(db.data.users.map((u) => [u.id, u.name]));
  const messages = db.data.messages.filter((m) => m.chatId === chat.id).sort((a, b) => a.time - b.time);
  const format = String(req.query.format || "csv").toLowerCase();

  if (format === "json") {
    res.setHeader("Content-Disposition", `attachment; filename="chatnova-${chat.id.slice(0, 8)}.json"`);
    return res.json({ chatId: chat.id, name: chat.name || "Chat", exportedAt: new Date().toISOString(), messages });
  }

  const header = ["id", "timestamp", "sender", "kind", "status", "text"].map(csvCell).join(",");
  const rows = messages.map((m) => [
    m.id,
    new Date(m.time).toISOString(),
    usersById.get(m.from) || m.from,
    m.kind || "text",
    m.status || "sent",
    chat.isSecret ? "[encrypted]" : (m.text || m.fileUrl || ""),
  ].map(csvCell).join(","));

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="chatnova-${chat.id.slice(0, 8)}.csv"`);
  res.send([header, ...rows].join("\r\n"));
});

// GET /api/chats/:id/messages
router.get("/:id/messages", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.id);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  const messages = db.data.messages.filter((m) => m.chatId === chat.id).sort((a, b) => a.time - b.time);
  res.json(messages);
});

// POST /api/chats/:id/messages  { text, kind?, fileUrl?, cipher? }
// V4 additions: block enforcement, whoCanMessage enforcement, disappearing-message expiry,
// and Secret Chat ciphertext passthrough (server stores/relays `cipher`, never plaintext).
router.post("/:id/messages", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.id);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });

  if (chat.type === "personal") {
    const otherId = chat.members.find((m) => m !== req.userId);
    if (await isBlockedEitherWay(req.userId, otherId)) {
      return res.status(403).json({ error: "You can't message this user" });
    }
    if (!canSee(req.userId, otherId, "whoCanMessage")) {
      return res.status(403).json({ error: "This user isn't accepting messages from you" });
    }
  }

  const { text, kind, fileUrl, scheduledFor, cipher, location, poll, liveDurationMs, clientTempId, replyTo } = req.body;
  if (fileUrl !== undefined && fileUrl !== null && fileUrl !== "" && !/^(\/uploads\/|https?:\/\/)/i.test(String(fileUrl).trim())) {
    return res.status(400).json({ error: "Invalid attachment URL" });
  }

  // Idempotency guard: prevent duplicate DB messages if a client retries with the same clientTempId.
  if (clientTempId) {
    const existing = db.data.messages.find(
      (m) => m.chatId === chat.id && m.from === req.userId && m.clientTempId === clientTempId
    );
    if (existing) return res.json(existing);
  }
  if (kind === "poll") {
    if (!poll?.question?.trim() || !Array.isArray(poll.options) || poll.options.filter((o) => o?.trim()).length < 2) {
      return res.status(400).json({ error: "A poll needs a question and at least 2 options" });
    }
  } else if (kind === "live_location") {
    if (!location) return res.status(400).json({ error: "Starting location required" });
  } else if (!text?.trim() && !fileUrl && !cipher && !(kind === "location" && location)) {
    return res.status(400).json({ error: "Message text, file, location, or cipher payload required" });
  }

  // @mentions: for group chats, match "@Name" in the text against current member names
  // (case-insensitive, longest-name-first so "Ravi Kumar" wins over "Ravi" when both exist).
  let mentions = [];
  if (chat.type === "group" && !chat.isSecret && text?.trim()) {
    const memberUsers = chat.members.map((id) => db.data.users.find((u) => u.id === id)).filter(Boolean);
    const sorted = [...memberUsers].sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0));
    const lowerText = text.toLowerCase();
    for (const u of sorted) {
      if (u.name && lowerText.includes(`@${u.name.toLowerCase()}`)) mentions.push(u.id);
    }
  }

  // Secret Chats: the client encrypts client-side (Web Crypto ECDH+AES-GCM, see
  // frontend/src/crypto.js) and sends `cipher: { iv, ciphertext }`. The server stores
  // and relays this opaque blob only — it CANNOT decrypt it (no private key exists
  // server-side). `text` is intentionally left empty for secret-chat messages.
  // Optional quoted reply reference (sanitized snapshot so deleted originals still render context)
  let replyRef = null;
  if (replyTo?.id) {
    const orig = db.data.messages.find((m) => m.id === replyTo.id && m.chatId === chat.id);
    if (orig) {
      const origSender = db.data.users.find((u) => u.id === orig.from);
      replyRef = {
        id: orig.id,
        from: orig.from,
        senderName: origSender?.name || "Unknown",
        kind: orig.kind || "text",
        text: chat.isSecret ? "Encrypted message" : String(orig.text || "").slice(0, 120),
      };
    }
  }

  const now = Date.now();
  const otherOnlineMembers = chat.members.filter((m) => m !== req.userId && isUserOnline(m));
  const message = {
    id: uuid(),
    clientTempId: clientTempId || null,
    replyTo: replyRef,
    chatId: chat.id,
    from: req.userId,
    text: chat.isSecret ? "" : (text?.trim() || ""),
    kind: kind || "text",
    fileUrl: fileUrl || null,
    location: (kind === "location" || kind === "live_location") ? location : null,
    liveUntil: kind === "live_location" ? now + Math.min(Math.max(Number(liveDurationMs) || 15 * 60 * 1000, 60 * 1000), 8 * 60 * 60 * 1000) : null,
    poll: kind === "poll" ? {
      question: poll.question.trim(),
      options: poll.options.filter((o) => o?.trim()).map((o) => ({ id: uuid(), text: o.trim(), votes: [] })),
    } : null,
    cipher: chat.isSecret ? (cipher || null) : null,
    time: now,
    updatedAt: now,
    status: otherOnlineMembers.length > 0 ? "delivered" : "sent",
    deliveredTo: otherOnlineMembers,
    seenBy: [],
    reactions: {},
    starredBy: [],
    mentions,
    forwardedFrom: null,
    scheduledFor: scheduledFor || null,
    expiresAt: computeExpiresAt(chat),
  };
  const outcome = await withDbLock(async () => {
    await db.read();
    const lockedChat = db.data.chats.find((c) => c.id === chat.id);
    if (!lockedChat || !lockedChat.members.includes(req.userId)) return { error: 404 };
    if (clientTempId) {
      const dup = db.data.messages.find(
        (m) => m.chatId === lockedChat.id && m.from === req.userId && m.clientTempId === clientTempId
      );
      if (dup) return { existing: dup };
    }
    db.data.messages.push(message);
    await db.write();
    return { chat: lockedChat, message };
  });
  if (outcome.error === 404) return res.status(404).json({ error: "Chat not found" });
  if (outcome.existing) return res.json(outcome.existing);

  emitToChatMembers(outcome.chat, "message:new", message);
  res.status(201).json(message);

  // --- V3 AI: automatic spam/scam detection + message classification ---
  // Skipped entirely for Secret Chats — the server never sees plaintext for them,
  // so there is nothing for the AI to analyze (this is a direct consequence of real
  // E2EE, not an oversight).
  if (!chat.isSecret && message.kind === "text" && message.text) {
    analyzeAndClassify(chat.id, message.id, message.text, req.app.get("io")).catch((e) =>
      console.error("[AI background analysis] failed:", e.message)
    );
  }
});

async function analyzeAndClassify(chatId, messageId, text, io) {
  const [safety, classification] = await Promise.all([analyzeMessage(text), classifyMessage(text)]);

  const result = await withDbLock(async () => {
    await db.read();
    const msg = db.data.messages.find((m) => m.id === messageId);
    if (!msg) return null; // deleted before analysis finished

    msg.spamScore = safety.spamScore;
    msg.isSuspicious = safety.isSuspicious;
    msg.spamReasons = safety.reasons;
    msg.category = classification.category;
    msg.updatedAt = Date.now();
    await db.write();

    const chat = db.data.chats.find((c) => c.id === chatId);
    return { msg: { ...msg }, chat };
  });
  if (!result) return;
  if (result.chat) emitToChatMembers(result.chat, "message:update", result.msg);
  else io.to(chatId).emit("message:update", result.msg);
}

// PATCH /api/chats/:chatId/messages/:msgId  { text? , reaction? }
router.patch("/:chatId/messages/:msgId", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === req.params.chatId);
    if (!chat || !chat.members.includes(req.userId)) return { status: 404, error: "Chat not found" };
    const msg = db.data.messages.find((m) => m.id === req.params.msgId && m.chatId === chat.id);
    if (!msg) return { status: 404, error: "Message not found" };

    const { text, reaction, star } = req.body;
    if (text !== undefined) {
      if (msg.from !== req.userId) return { status: 403, error: "Can only edit your own messages" };
      msg.text = text.trim();
      msg.edited = true;
    }
    if (reaction !== undefined) {
      msg.reactions ||= {};
      if (msg.reactions[req.userId] === reaction) delete msg.reactions[req.userId];
      else msg.reactions[req.userId] = reaction;
    }
    if (star !== undefined) {
      msg.starredBy ||= [];
      const has = msg.starredBy.includes(req.userId);
      if (star && !has) msg.starredBy.push(req.userId);
      if (!star && has) msg.starredBy = msg.starredBy.filter((id) => id !== req.userId);
    }
    const changed = text !== undefined || reaction !== undefined || star !== undefined;
    if (changed) {
      msg.updatedAt = Date.now();
      await db.write();
    }
    return { status: 200, chat, msg: { ...msg }, changed };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  if (outcome.changed) emitToChatMembers(outcome.chat, "message:update", outcome.msg);
  res.json(outcome.msg);
});

// DELETE /api/chats/:chatId/messages/:msgId
router.delete("/:chatId/messages/:msgId", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === req.params.chatId);
    if (!chat || !chat.members.includes(req.userId)) return { status: 404, error: "Chat not found" };
    const msg = db.data.messages.find((m) => m.id === req.params.msgId && m.chatId === chat.id);
    if (!msg) return { status: 404, error: "Message not found" };
    if (msg.from !== req.userId) return { status: 403, error: "Can only delete your own messages" };

    db.data.messages = db.data.messages.filter((m) => m.id !== msg.id);
    await db.write();
    return { status: 200, chat, id: msg.id };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  emitToChatMembers(outcome.chat, "message:delete", { id: outcome.id, chatId: outcome.chat.id });
  res.json({ ok: true });
});

// POST /api/chats/:id/seen — mark messages as seen by me.
// V4: honors MY OWN "readReceipts" privacy setting — if I've turned read receipts off,
// my seen-status is tracked internally (for my own unread counts) but never broadcast
// to the sender, matching "if you turn off read receipts, others can't see yours either."
router.post("/:id/seen", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === req.params.id);
    if (!chat || !chat.members.includes(req.userId)) return { status: 404, error: "Chat not found" };

    const me = db.data.users.find((u) => u.id === req.userId);
    const receiptsVisible = (me?.privacySettings?.readReceipts || "everyone") !== "nobody";

    const updated = [];
    db.data.messages.forEach((m) => {
      m.seenBy ||= [];
      if (m.chatId === chat.id && m.from !== req.userId && !m.seenBy.includes(req.userId)) {
        m.seenBy.push(req.userId);
        if (receiptsVisible) {
          m.status = "seen";
          m.updatedAt = Date.now();
        }
        updated.push({ ...m });
      }
    });
    if (updated.length > 0) await db.write();
    return { status: 200, chat, updated, receiptsVisible };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  if (outcome.receiptsVisible) outcome.updated.forEach((m) => emitToChatMembers(outcome.chat, "message:update", m));
  res.json({ ok: true, updated: outcome.updated.length });
});

// GET /api/chats/meta/search?q= — excludes hidden chats (V4: hidden-chat search leakage prevention)
router.get("/meta/search", async (req, res) => {
  await db.read();
  const q = (req.query.q || "").toLowerCase().trim();
  const { userId } = req;
  if (!q) return res.json([]);

  const myChats = db.data.chats.filter((c) => c.members.includes(userId) && !isHiddenFor(c, userId));
  const results = [];
  for (const chat of myChats) {
    const summary = chatSummary(chat, userId);
    const label = chat.type === "group" ? chat.name : summary.otherUser?.name;
    const nameHit = label?.toLowerCase().includes(q);
    const chatMessages = db.data.messages.filter((m) => m.chatId === chat.id).sort((a, b) => b.time - a.time);
    // Secret chat messages have no server-readable `text` (see POST /:id/messages), so
    // they simply can't match a text search — another direct, honest consequence of E2EE.
    const matchedMsg = chatMessages.find((m) => m.text?.toLowerCase().includes(q));
    if (nameHit || matchedMsg) results.push({ chatId: chat.id, label, matchedMsg: matchedMsg || null, type: chat.type });
  }
  res.json(results);
});

// POST /api/chats/:chatId/messages/:msgId/forward  { toChatIds: [chatId, ...] }
// Copies a message's content into one or more other chats the user is a member of.
router.post("/:chatId/messages/:msgId/forward", async (req, res) => {
  await db.read();
  const sourceChat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!sourceChat || !sourceChat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  const original = db.data.messages.find((m) => m.id === req.params.msgId && m.chatId === sourceChat.id);
  if (!original) return res.status(404).json({ error: "Message not found" });
  if (sourceChat.isSecret) return res.status(403).json({ error: "Secret Chat messages can't be forwarded" });

  const toChatIds = Array.isArray(req.body?.toChatIds) ? req.body.toChatIds : [];
  const created = [];
  for (const targetId of toChatIds) {
    const target = db.data.chats.find((c) => c.id === targetId);
    if (!target || !target.members.includes(req.userId) || target.isSecret) continue;

    const now = Date.now();
    const otherOnline = target.members.filter((m) => m !== req.userId && isUserOnline(m));
    const forwarded = {
      id: uuid(), chatId: target.id, from: req.userId,
      text: original.text || "", kind: original.kind, fileUrl: original.fileUrl || null,
      location: original.location || null, cipher: null, time: now, updatedAt: now,
      status: otherOnline.length > 0 ? "delivered" : "sent", deliveredTo: otherOnline,
      seenBy: [], reactions: {}, starredBy: [], mentions: [], forwardedFrom: original.from,
      scheduledFor: null, expiresAt: computeExpiresAt(target),
    };
    db.data.messages.push(forwarded);
    created.push(forwarded);
    emitToChatMembers(target, "message:new", forwarded);
  }
  await db.write();
  res.status(201).json({ forwarded: created.length, messages: created });
});

// GET /api/chats/meta/starred — all messages I've starred, across every chat I'm in
router.get("/meta/starred", async (req, res) => {
  await db.read();
  const myChatIds = new Set(db.data.chats.filter((c) => c.members.includes(req.userId)).map((c) => c.id));
  const starred = db.data.messages
    .filter((m) => myChatIds.has(m.chatId) && m.starredBy?.includes(req.userId))
    .sort((a, b) => b.time - a.time);
  res.json(starred);
});

// POST /api/chats/:chatId/pin  { messageId }  |  DELETE to unpin
router.post("/:chatId/pin", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  const msg = db.data.messages.find((m) => m.id === req.body.messageId && m.chatId === chat.id);
  if (!msg) return res.status(404).json({ error: "Message not found" });
  chat.pinnedMessageId = msg.id;
  await db.write();
  emitToChatMembers(chat, "chat:pin", { chatId: chat.id, pinnedMessageId: msg.id });
  res.json({ pinnedMessageId: msg.id });
});
router.delete("/:chatId/pin", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  chat.pinnedMessageId = null;
  await db.write();
  emitToChatMembers(chat, "chat:pin", { chatId: chat.id, pinnedMessageId: null });
  res.json({ pinnedMessageId: null });
});

// PATCH /api/chats/:chatId/wallpaper  { wallpaper: "#hexcolor" | null }
// Simplification note: wallpaper is stored per-chat (shared), not per-viewer like WhatsApp's
// "just for me" option — every member of the chat sees the same wallpaper.
router.patch("/:chatId/wallpaper", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  chat.wallpaper = req.body.wallpaper || null;
  await db.write();
  emitToChatMembers(chat, "chat:updated", { chatId: chat.id, wallpaper: chat.wallpaper });
  res.json({ wallpaper: chat.wallpaper });
});

// GET /api/chats/group/:inviteCode/preview — name + member count, before joining
router.get("/group/:inviteCode/preview", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.type === "group" && c.inviteCode === req.params.inviteCode);
  if (!chat) return res.status(404).json({ error: "Invalid or expired invite link" });
  res.json({ id: chat.id, name: chat.name, memberCount: chat.members.length, alreadyMember: chat.members.includes(req.userId) });
});

// POST /api/chats/group/:inviteCode/join
router.post("/group/:inviteCode/join", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.type === "group" && c.inviteCode === req.params.inviteCode);
  if (!chat) return res.status(404).json({ error: "Invalid or expired invite link" });
  if (!chat.members.includes(req.userId)) {
    chat.members.push(req.userId);
    await db.write();
    emitToChatMembers(chat, "group:memberJoined", { chatId: chat.id, userId: req.userId });
    emitToUser(req.userId, "chat:new", chatSummary(chat, req.userId));
  }
  res.json(chatSummary(chat, req.userId));
});

// POST /api/chats/:chatId/invite-code/regenerate — admins can invalidate the old link
router.post("/:chatId/invite-code/regenerate", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || chat.type !== "group" || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Group not found" });
  const admins = Array.isArray(chat.adminIds) && chat.adminIds.length ? chat.adminIds : [chat.members[0]];
  if (!admins.includes(req.userId)) return res.status(403).json({ error: "Only group admins can regenerate the invite link" });
  chat.inviteCode = uuid().slice(0, 8);
  await db.write();
  res.json({ inviteCode: chat.inviteCode });
});

// POST /api/chats/:chatId/messages/:msgId/vote  { optionId }
// Single-choice voting: picking a new option clears any previous vote by this user in the
// same poll. Sending the same optionId again un-votes it (toggle).
router.post("/:chatId/messages/:msgId/vote", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === req.params.chatId);
    if (!chat || !chat.members.includes(req.userId)) return { status: 404, error: "Chat not found" };
    const msg = db.data.messages.find((m) => m.id === req.params.msgId && m.chatId === chat.id && m.kind === "poll");
    if (!msg?.poll) return { status: 404, error: "Poll not found" };

    const { optionId } = req.body;
    if (msg.poll.closed) return { status: 409, error: "This poll is closed" };
    const target = msg.poll.options.find((o) => o.id === optionId);
    if (!target) return { status: 404, error: "Option not found" };

    target.votes ||= [];
    const alreadyOnTarget = target.votes.includes(req.userId);
    for (const opt of msg.poll.options) opt.votes = (opt.votes || []).filter((id) => id !== req.userId);
    if (!alreadyOnTarget) target.votes.push(req.userId);

    msg.updatedAt = Date.now();
    await db.write();
    return { status: 200, chat, msg: { ...msg } };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  emitToChatMembers(outcome.chat, "message:update", outcome.msg);
  res.json(outcome.msg);
});

// POST /api/chats/:chatId/messages/:msgId/close-poll — only the poll creator can close it
router.post("/:chatId/messages/:msgId/close-poll", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === req.params.chatId);
    if (!chat || !chat.members.includes(req.userId)) return { status: 404, error: "Chat not found" };
    const msg = db.data.messages.find((m) => m.id === req.params.msgId && m.chatId === chat.id && m.kind === "poll");
    if (!msg?.poll) return { status: 404, error: "Poll not found" };
    if (msg.from !== req.userId) return { status: 403, error: "Only the poll creator can close this poll" };

    msg.poll.closed = true;
    msg.poll.closedAt = Date.now();
    msg.updatedAt = Date.now();
    await db.write();
    return { status: 200, chat, msg: { ...msg } };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  emitToChatMembers(outcome.chat, "message:update", outcome.msg);
  res.json(outcome.msg);
});

// PATCH /api/chats/:chatId — update group name / description (admin only)
router.patch("/:chatId", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || chat.type !== "group" || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Group not found" });
  const admins = Array.isArray(chat.adminIds) && chat.adminIds.length ? chat.adminIds : [chat.members[0]];
  if (!admins.includes(req.userId)) return res.status(403).json({ error: "Only group admins can edit group info" });

  const { name, description } = req.body || {};
  if (name !== undefined && String(name).trim()) chat.name = String(name).trim().slice(0, 80);
  if (description !== undefined) chat.description = String(description).trim().slice(0, 300);
  await db.write();

  emitToChatMembers(chat, "chat:updated", { chatId: chat.id, name: chat.name, description: chat.description || "" });
  res.json(chatSummary(chat, req.userId));
});

// POST /api/chats/:chatId/members  { userId } — add a member to a group (admin only)
router.post("/:chatId/members", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || chat.type !== "group" || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Group not found" });
  const admins = Array.isArray(chat.adminIds) && chat.adminIds.length ? chat.adminIds : [chat.members[0]];
  if (!admins.includes(req.userId)) return res.status(403).json({ error: "Only group admins can add members" });

  const { userId } = req.body || {};
  const target = db.data.users.find((u) => u.id === userId);
  if (!target) return res.status(404).json({ error: "User not found" });
  if (chat.members.includes(userId)) return res.json({ ok: true, alreadyMember: true });
  chat.members.push(userId);
  await db.write();

  emitToChatMembers(chat, "group:memberJoined", { chatId: chat.id, userId });
  emitToUser(userId, "chat:new", chatSummary(chat, userId));
  res.json({ ok: true, memberCount: chat.members.length });
});

// DELETE /api/chats/:chatId/members/:userId — remove a member (admin) or leave (self)
router.delete("/:chatId/members/:userId", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || chat.type !== "group" || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Group not found" });
  const targetId = req.params.userId;
  const admins = Array.isArray(chat.adminIds) && chat.adminIds.length ? chat.adminIds : [chat.members[0]];
  if (targetId !== req.userId && !admins.includes(req.userId)) {
    return res.status(403).json({ error: "Only group admins can remove members" });
  }
  chat.members = chat.members.filter((id) => id !== targetId);
  if (Array.isArray(chat.adminIds)) chat.adminIds = chat.adminIds.filter((id) => id !== targetId);
  await db.write();

  emitToChatMembers(chat, "group:memberJoined", { chatId: chat.id, removedUserId: targetId });
  emitToUser(targetId, "chat:updated", { chatId: chat.id, removed: true });
  res.json({ ok: true, memberCount: chat.members.length });
});

// PATCH /api/chats/:chatId/messages/:msgId/live-location  { lat, lng }
// Only the original sharer can push updates, and only while still within liveUntil.
router.patch("/:chatId/messages/:msgId/live-location", async (req, res) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === req.params.chatId);
  if (!chat || !chat.members.includes(req.userId)) return res.status(404).json({ error: "Chat not found" });
  const msg = db.data.messages.find((m) => m.id === req.params.msgId && m.chatId === chat.id && m.kind === "live_location");
  if (!msg) return res.status(404).json({ error: "Live location message not found" });
  if (msg.from !== req.userId) return res.status(403).json({ error: "Only the sharer can update this location" });
  if (!msg.liveUntil || msg.liveUntil < Date.now()) return res.status(410).json({ error: "Live location sharing has ended" });

  const { lat, lng } = req.body;
  if (typeof lat !== "number" || typeof lng !== "number") return res.status(400).json({ error: "lat/lng required" });
  msg.location = { lat, lng };
  msg.updatedAt = Date.now();
  await db.write();
  emitToChatMembers(chat, "message:update", msg);
  res.json(msg);
});

// POST /api/chats/:chatId/messages/:msgId/live-location/stop
router.post("/:chatId/messages/:msgId/live-location/stop", async (req, res) => {
  const outcome = await withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === req.params.chatId);
    if (!chat || !chat.members.includes(req.userId)) return { status: 404, error: "Chat not found" };
    const msg = db.data.messages.find((m) => m.id === req.params.msgId && m.chatId === chat.id && m.kind === "live_location");
    if (!msg) return { status: 404, error: "Live location message not found" };
    if (msg.from !== req.userId) return { status: 403, error: "Only the sharer can stop this" };
    msg.liveUntil = Date.now() - 1;
    msg.updatedAt = Date.now();
    await db.write();
    return { status: 200, chat, msg: { ...msg } };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  emitToChatMembers(outcome.chat, "message:update", outcome.msg);
  res.json(outcome.msg);
});

export default router;
