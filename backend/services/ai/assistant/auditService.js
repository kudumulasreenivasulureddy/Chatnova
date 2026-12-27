import { db, uuid } from "../../../db.js";

export async function logAiAction(userId, { action, dataAccessed, result, confirmed }) {
  await db.read();
  db.data.aiAuditLog.push({
    id: uuid(), userId, action, dataAccessed, result, confirmed, createdAt: Date.now(),
  });
  await db.write();
}

export async function listAuditLog(userId, { page = 1, limit = 50 } = {}) {
  await db.read();
  const items = db.data.aiAuditLog.filter((e) => e.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  const start = (page - 1) * limit;
  return { results: items.slice(start, start + limit), total: items.length };
}

export async function clearAuditLog(userId) {
  await db.read();
  db.data.aiAuditLog = db.data.aiAuditLog.filter((e) => e.userId !== userId);
  await db.write();
  return { ok: true };
}
