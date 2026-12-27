import { db } from "../../db.js";

/**
 * Role → permission mapping. This REPLACES the V5 phone-list-based
 * requirePlatformAdmin() with a real role system, per that file's own TODO comment.
 * requirePlatformAdmin() is kept as a thin backward-compatible wrapper (super_admin
 * check) so nothing that used it in V5/V6 breaks.
 */
const ROLE_PERMISSIONS = {
  super_admin: ["*"], // everything, including granting/revoking other admins
  admin: [
    "users.view", "users.suspend", "users.restore", "users.sessions",
    "moderation.view", "moderation.resolve",
    "communities.moderate", "channels.moderate", "business.moderate",
    "analytics.view", "health.view", "audit.view", "admins.view", "admins.manage",
  ],
  moderator: ["moderation.view", "moderation.resolve", "communities.moderate", "channels.moderate", "users.view"],
  support: ["users.view", "users.sessions"],
  finance: ["payments.view", "payments.refund_view", "analytics.view"],
  business_reviewer: ["business.moderate", "business.verify"],
};

export function roleHasPermission(role, permission) {
  if (!role) return false;
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return false;
  return perms.includes("*") || perms.includes(permission);
}

export async function getAdminRole(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  return user?.adminRole || null;
}

export function requirePermission(permission) {
  return async (req, res, next) => {
    const role = await getAdminRole(req.userId);
    if (!roleHasPermission(role, permission)) {
      return res.status(403).json({ error: `Admin permission required: ${permission}` });
    }
    req.adminRole = role;
    next();
  };
}

// For endpoints like "am I an admin at all" (dashboard shell / nav visibility) rather
// than a specific permission.
export function requireAnyAdminRole() {
  return async (req, res, next) => {
    const role = await getAdminRole(req.userId);
    if (!role) return res.status(403).json({ error: "Admin access required" });
    req.adminRole = role;
    next();
  };
}

export const ALL_ROLES = Object.keys(ROLE_PERMISSIONS);
