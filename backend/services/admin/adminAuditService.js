import { db, uuid } from "../../db.js";

export async function logAdminAction(adminUserId, { action, target, detail }) {
  await db.read();
  db.data.adminAuditLog.push({
    id: uuid(), adminUserId, action, target: target || null, detail: detail || null, createdAt: Date.now(),
  });
  await db.write();
}

export async function listAdminAuditLog({ page = 1, limit = 50 } = {}) {
  await db.read();
  const items = [...db.data.adminAuditLog].sort((a, b) => b.createdAt - a.createdAt);
  const start = (page - 1) * limit;
  return { results: items.slice(start, start + limit), total: items.length };
}
