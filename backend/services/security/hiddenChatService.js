import { db, withDbLock } from "../../db.js";

export async function hideChat(userId, chatId) {
  return withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === chatId);
    if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");
    chat.hiddenBy ||= [];
    if (!chat.hiddenBy.includes(userId)) chat.hiddenBy.push(userId);
    await db.write();
    return { ok: true };
  });
}

export async function unhideChat(userId, chatId) {
  return withDbLock(async () => {
    await db.read();
    const chat = db.data.chats.find((c) => c.id === chatId);
    if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");
    chat.hiddenBy = (chat.hiddenBy || []).filter((id) => id !== userId);
    await db.write();
    return { ok: true };
  });
}

// isHiddenFor(chat, userId) — used by routes/chats.js to filter BOTH the normal chat
// list AND search results, so a hidden chat never leaks through either surface.
export function isHiddenFor(chat, userId) {
  return (chat.hiddenBy || []).includes(userId);
}
