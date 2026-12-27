import { db } from "../db.js";
import { roleHasPermission } from "../services/admin/adminAuthService.js";

// V8: replaces the V5 phone-list gate with the real role system (see the TODO this
// file used to carry, and services/admin/adminAuthService.js for the role/permission
// table). Kept under the same filename/export so V5/V6 routes that already import
// requirePlatformAdmin() from here keep working unmodified.
//
// Bootstrapping the FIRST super_admin still needs a one-time env-based step (there's
// no admin yet to grant the role via the API) — see ADMIN_PHONE_NUMBERS below.

function bootstrapAdminPhones() {
  return (process.env.ADMIN_PHONE_NUMBERS || "").split(",").map((p) => p.trim()).filter(Boolean);
}

export function requirePlatformAdmin() {
  return async (req, res, next) => {
    await db.read();
    const user = db.data.users.find((u) => u.id === req.userId);
    if (!user) return res.status(401).json({ error: "Not authenticated" });

    // Real role check first.
    if (roleHasPermission(user.adminRole, "*") || user.adminRole === "super_admin") return next();

    // Bootstrap fallback: a phone listed in ADMIN_PHONE_NUMBERS is treated as
    // super_admin even before anyone has explicitly granted them the role in the DB —
    // this is how you create your first admin. Once granted for real (see
    // routes/admin/roles.js), the DB role takes over.
    const bootstrapAdmins = bootstrapAdminPhones();
    if (bootstrapAdmins.length > 0 && bootstrapAdmins.includes(user.phone)) return next();

    return res.status(403).json({ error: "Platform admin access required" });
  };
}
