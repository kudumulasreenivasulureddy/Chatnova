import { db } from "../../../db.js";

/**
 * Spec section 15/25: AI access must be permission-based, user-controlled, auditable,
 * revocable — and defaults to privacy-friendly. This is the single function every AI
 * feature (search, memory, summarize, document assistant, etc.) must call before
 * reading chat content, so the permission model lives in one place, not re-implemented
 * per feature.
 */
export async function canAiAccessChat(userId, chatId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) return false;

  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!chat || !chat.members.includes(userId)) return false;

  // Secret chats are end-to-end encrypted server-side (V4) — the server literally
  // cannot read their content, so AI access is a moot point, but we also explicitly
  // deny it here rather than relying solely on "the text is ciphertext anyway."
  if (chat.isSecret) return false;

  // Hidden chats: spec says "do not expose hidden/secret chat content through normal
  // search" — extend the same rule to every AI feature, not just search.
  if (chat.hiddenBy?.includes(userId)) return false;

  const access = user.aiPreferences?.contextAccess;
  if (!access) return false;
  if (access.selectedChats?.includes(chatId)) return true;

  // "currentChat" access is intentionally NOT resolved here — a "current chat" concept
  // is a frontend/session notion (which chat the user has open right now), not something
  // the backend can independently verify from a chatId alone. Callers that want
  // "currentChat" semantics should pass the open chat's id through `selectedChats`-style
  // explicit permission instead; this keeps the server as the actual authority on access
  // rather than trusting a frontend-asserted "this is my current chat" claim.
  return false;
}

export async function filterAccessibleChatIds(userId, chatIds) {
  const results = await Promise.all(chatIds.map(async (id) => [id, await canAiAccessChat(userId, id)]));
  return results.filter(([, ok]) => ok).map(([id]) => id);
}

export async function getPreferences(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");
  return user.aiPreferences;
}

export async function updatePreferences(userId, updates) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");

  if (updates.memoryEnabled !== undefined) user.aiPreferences.memoryEnabled = !!updates.memoryEnabled;
  if (updates.dailySummaryEnabled !== undefined) user.aiPreferences.dailySummaryEnabled = !!updates.dailySummaryEnabled;
  if (updates.notificationsEnabled !== undefined) user.aiPreferences.notificationsEnabled = !!updates.notificationsEnabled;
  if (updates.contextAccess) {
    Object.assign(user.aiPreferences.contextAccess, updates.contextAccess);
  }

  await db.write();
  return user.aiPreferences;
}
