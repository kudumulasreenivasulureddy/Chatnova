import { db } from "../../db.js";
import { listSessions } from "../sessionService.js";
import { logAdminAction } from "./adminAuditService.js";

export async function searchUsers(query, { page = 1, limit = 20 } = {}) {
  await db.read();
  let items = db.data.users;
  if (query) {
    const q = query.toLowerCase();
    items = items.filter((u) => u.name.toLowerCase().includes(q) || u.phone.includes(q));
  }
  const start = (page - 1) * limit;
  return {
    results: items.slice(start, start + limit).map(({ id, name, phone, avatarColor, accountStatus, adminRole, createdAt }) => ({ id, name, phone, avatarColor, accountStatus, adminRole, createdAt })),
    total: items.length,
  };
}

export async function getUserDetail(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");
  const { twoFactor, ...safe } = user; // never leak the 2FA secret to an admin view
  return { ...safe, twoFactorEnabled: twoFactor?.enabled || false };
}

export async function suspendUser(adminUserId, userId, reason) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");
  if (user.adminRole) throw new Error("Cannot suspend another admin — revoke their admin role first");

  user.accountStatus = "suspended";
  await db.write();
  await logAdminAction(adminUserId, { action: "user.suspend", target: userId, detail: reason });
  return user;
}

export async function restoreUser(adminUserId, userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");

  user.accountStatus = "active";
  await db.write();
  await logAdminAction(adminUserId, { action: "user.restore", target: userId });
  return user;
}

export async function getUserSessions(userId) {
  return listSessions(userId); // reuses V2's session service — no duplicate session tracking
}
