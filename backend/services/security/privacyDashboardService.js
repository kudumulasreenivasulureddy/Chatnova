import { db } from "../../db.js";
import { listSessions } from "../sessionService.js";
import { listBlocked } from "./blockService.js";

export async function getPrivacyDashboard(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");

  const devices = await listSessions(userId);
  const blocked = await listBlocked(userId);
  const hiddenChats = db.data.chats.filter((c) => (c.hiddenBy || []).includes(userId));
  const recentLogins = (db.data.loginHistory || [])
    .filter((l) => l.userId === userId)
    .sort((a, b) => b.time - a.time)
    .slice(0, 10);
  const secretChats = db.data.chats.filter((c) => c.isSecret && c.members.includes(userId));

  return {
    accountSecurity: {
      appLockEnabled: !!user.appLock?.enabled,
      biometricRegistered: (user.webauthnCredentials || []).length > 0,
      activeDeviceCount: devices.length,
    },
    devices,
    loginHistory: recentLogins,
    privacySettings: user.privacySettings,
    blockedUsers: blocked,
    hiddenChatsCount: hiddenChats.length,
    secretChatsCount: secretChats.length,
    disappearingDefaultsCount: db.data.chats.filter((c) => c.members.includes(userId) && c.disappearing?.enabled).length,
  };
}
