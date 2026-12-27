import { registerExecutor } from "./confirmationService.js";
import { createReminder } from "../reminderService.js";
import { createEvent } from "../../events/eventService.js";
import { createTask } from "./taskService.js";
import { createNote } from "./noteService.js";
import { db, uuid } from "../../../db.js";
import { analyzeMessage } from "../safetyService.js";

/**
 * Every AI capability that mutates data or sends something registers its real executor
 * here. Routes/the assistant's own logic call confirmationService.proposeAction() with
 * one of these `type` strings — they never call these underlying services directly,
 * so there's no code path where an AI action skips confirmation.
 */

registerExecutor("create_reminder", async (userId, payload) => {
  return createReminder(userId, {
    chatId: payload.chatId || null, messageId: payload.messageId || null,
    type: payload.type || "general", title: payload.title, date: payload.date,
  });
});

registerExecutor("create_event", async (userId, payload, io) => {
  return createEvent(io, userId, {
    title: payload.title, description: payload.description || "",
    date: payload.date, startTime: payload.startTime || null, endTime: payload.endTime || null,
    location: payload.location || "", isOnline: !!payload.isOnline,
    inviteeUserIds: payload.inviteeUserIds || [], inviteeChatIds: payload.inviteeChatIds || [],
  });
});

registerExecutor("create_task", async (userId, payload) => {
  return createTask(userId, { title: payload.title, due: payload.due, sourceMessageId: payload.sourceMessageId, sourceChatId: payload.sourceChatId });
});

registerExecutor("create_note", async (userId, payload) => {
  return createNote(userId, {
    title: payload.title, content: payload.content, tags: payload.tags || [],
    sourceMessageIds: payload.sourceMessageIds || [],
  });
});

// "Send message" drafted by the AI Message Writer — spec section 9/16: drafts only,
// confirmation required, never auto-sent. This is the one place it's actually sent.
registerExecutor("send_message", async (userId, payload, io) => {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === payload.chatId);
  if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");

  const message = {
    id: uuid(), chatId: chat.id, from: userId, text: payload.text.trim(), kind: "text",
    fileUrl: null, time: Date.now(), status: "sent", seenBy: [], reactions: {}, aiDrafted: true,
  };
  db.data.messages.push(message);
  await db.write();
  chat.members.forEach((uid) => io?.to(`user:${uid}`).emit("message:new", message));

  // Same background safety pass as normal messages (V3) — an AI-drafted message isn't
  // exempt from spam/scam analysis.
  analyzeMessage(message.text).catch(() => {});
  return message;
});

registerExecutor("delete_message", async (userId, payload) => {
  await db.read();
  const msg = db.data.messages.find((m) => m.id === payload.messageId);
  if (!msg) throw new Error("Message not found");
  if (msg.from !== userId) throw new Error("Can only delete your own messages");
  db.data.messages = db.data.messages.filter((m) => m.id !== payload.messageId);
  await db.write();
  return { ok: true };
});
