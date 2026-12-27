import { db, uuid } from "../../../db.js";
import { getPreferences } from "./contextPermissionService.js";

/**
 * Spec section 7/25: "opt-in", "Do not silently store private conversations as
 * permanent AI memory." This store is NEVER written to automatically — every entry
 * here exists because the user explicitly called saveMemory() (e.g. via a "Remember
 * this" action in the AI Assistant or a confirmed Chat→Notes/Task action that also
 * chose to save to memory). Reading FROM memory to answer questions is separate from
 * writing TO it, and writing always requires both memoryEnabled=true and an explicit call.
 */

export async function saveMemory(userId, { content, sourceType = "manual", sourceId = null }) {
  await db.read();
  const prefs = await getPreferences(userId);
  if (!prefs.memoryEnabled) {
    throw new Error("AI memory is disabled — enable it in AI Settings before saving memories.");
  }

  const entry = { id: uuid(), userId, content: String(content).slice(0, 2000), sourceType, sourceId, createdAt: Date.now() };
  db.data.aiMemory.push(entry);
  await db.write();
  return entry;
}

export async function listMemory(userId) {
  await db.read();
  return db.data.aiMemory.filter((m) => m.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
}

export async function searchMemory(userId, query) {
  await db.read();
  const prefs = await getPreferences(userId);
  if (!prefs.memoryEnabled) return [];

  const q = query.toLowerCase();
  return db.data.aiMemory.filter((m) => m.userId === userId && m.content.toLowerCase().includes(q));
}

export async function deleteMemory(userId, memoryId) {
  await db.read();
  const before = db.data.aiMemory.length;
  db.data.aiMemory = db.data.aiMemory.filter((m) => !(m.id === memoryId && m.userId === userId));
  await db.write();
  return db.data.aiMemory.length < before;
}

export async function clearAllMemory(userId) {
  await db.read();
  db.data.aiMemory = db.data.aiMemory.filter((m) => m.userId !== userId);
  await db.write();
  return { ok: true };
}
