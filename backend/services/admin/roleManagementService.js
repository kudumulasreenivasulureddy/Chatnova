import { db } from "../../db.js";
import { ALL_ROLES } from "./adminAuthService.js";
import { logAdminAction } from "./adminAuditService.js";

export async function grantRole(grantingAdminId, targetUserId, role) {
  if (!ALL_ROLES.includes(role)) throw new Error(`Invalid role: ${role}. Valid: ${ALL_ROLES.join(", ")}`);
  await db.read();
  const user = db.data.users.find((u) => u.id === targetUserId);
  if (!user) throw new Error("User not found");

  if (grantingAdminId === targetUserId) throw new Error('You cannot change your own admin role');

  // SECURITY: admins.manage is held by both 'super_admin' and plain 'admin' (see
  // ROLE_PERMISSIONS). Without this check, a plain 'admin' could grant 'super_admin'
  // to any account (privilege escalation), or overwrite an existing super_admin's role.
  // Only an existing super_admin may create another super_admin or change one.
  const grantingAdmin = db.data.users.find((u) => u.id === grantingAdminId);
  const grantingRole = grantingAdmin?.adminRole;
  if ((role === "super_admin" || user.adminRole === "super_admin") && grantingRole !== "super_admin") {
    throw new Error("Only a super_admin can grant the super_admin role or modify an existing super_admin");
  }

  user.adminRole = role;
  await db.write();
  await logAdminAction(grantingAdminId, { action: "role.grant", target: targetUserId, detail: role });
  return user;
}

export async function revokeRole(grantingAdminId, targetUserId) {
  if (grantingAdminId === targetUserId) throw new Error('You cannot revoke your own admin role');
  await db.read();
  const user = db.data.users.find((u) => u.id === targetUserId);
  if (!user) throw new Error("User not found");

  // SECURITY: same reasoning as grantRole — a plain 'admin' must not be able to demote
  // a super_admin. Only another super_admin can revoke a super_admin's role.
  const grantingAdmin = db.data.users.find((u) => u.id === grantingAdminId);
  const grantingRole = grantingAdmin?.adminRole;
  if (user.adminRole === "super_admin" && grantingRole !== "super_admin") {
    throw new Error("Only a super_admin can revoke another super_admin's role");
  }

  const previousRole = user.adminRole;
  user.adminRole = null;
  await db.write();
  await logAdminAction(grantingAdminId, { action: "role.revoke", target: targetUserId, detail: previousRole });
  return user;
}

export async function listAdmins() {
  await db.read();
  return db.data.users.filter((u) => u.adminRole).map(({ id, name, phone, adminRole }) => ({ id, name, phone, adminRole }));
}
