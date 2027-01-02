import { db, withDbLock } from "../../db.js";
import { emitToChatMembers } from "../../realtime/realtimeServer.js";

// Off / 24h / 7d / 30d, plus a custom option if the caller passes a raw ms value —
// the architecture supports any duration, these are just the UI presets from the spec.
export const DURATION_PRESETS = {
  off: null,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

export async function setDisappearing(userId, chatId, preset) {
  const outcome = await withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === chatId);
    if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");

    let durationMs = null;
    if (preset in DURATION_PRESETS) {
      durationMs = DURATION_PRESETS[preset];
    } else {
      const n = Number(preset);
      durationMs = Number.isFinite(n) && n >= 60 * 1000 ? Math.min(n, 365 * 24 * 60 * 60 * 1000) : null;
    }
    chat.disappearing = { enabled: !!durationMs, durationMs };
    await db.write();
    return { chat, disappearing: chat.disappearing };
  });
  emitToChatMembers(outcome.chat, "chat:updated", { chatId: outcome.chat.id, disappearing: outcome.disappearing });
  return outcome.disappearing;
}

// Called whenever a message is created in a chat with disappearing enabled.
export function computeExpiresAt(chat) {
  if (!chat.disappearing?.enabled || !chat.disappearing.durationMs) return null;
  return Date.now() + chat.disappearing.durationMs;
}

// Server-side sweep — this is what makes it real expiry, not just a UI filter.
// Called on an interval from server.js; deletes expired messages and returns which
// chats had messages removed so the caller can broadcast `message:delete` over Socket.IO.
export async function sweepExpiredMessages() {
  return withDbLock(async () => {
    await db.read();
    const now = Date.now();
    const expired = db.data.messages.filter((m) => m.expiresAt && m.expiresAt <= now);
    if (expired.length === 0) return [];

    const expiredIds = new Set(expired.map((m) => m.id));
    db.data.messages = db.data.messages.filter((m) => !expiredIds.has(m.id));
    await db.write();

    return expired.map((m) => ({ id: m.id, chatId: m.chatId }));
  });
}
