import { db } from "../../db.js";

const VALID_FIELDS = [
  "lastSeen", "onlineStatus", "profilePhoto", "about",
  "readReceipts", "typingIndicator",
  "whoCanAddToGroups", "whoCanCall", "whoCanMessage",
];
const VALID_VALUES = ["everyone", "contacts", "nobody"];

export async function getPrivacySettings(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");
  return user.privacySettings;
}

export async function updatePrivacySettings(userId, updates) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");

  // Explicit allow-list — prevents arbitrary/unexpected keys from being merged in
  // (defense against prototype-pollution-style payloads; see SECURITY-AUDIT.md).
  for (const [key, value] of Object.entries(updates || {})) {
    if (!VALID_FIELDS.includes(key)) continue;
    if (!VALID_VALUES.includes(value)) continue;
    user.privacySettings[key] = value;
  }
  await db.write();
  return user.privacySettings;
}

// "Contacts" in this app = people you already share a chat with (no separate contacts
// list exists yet). Good enough for enforcing "contacts only" visibility today; if a
// dedicated contacts list is added later, swap the implementation here only.
function areContacts(userId, otherId) {
  return db.data.chats.some((c) => c.type === "personal" && c.members.includes(userId) && c.members.includes(otherId));
}

// canSee(viewerId, ownerId, field) — the single enforcement point every other route
// should call before exposing last-seen/photo/about, or before honoring read-receipts
// / typing-indicator visibility for `ownerId` to `viewerId`.
export function canSee(viewerId, ownerId, field) {
  if (viewerId === ownerId) return true;
  const owner = db.data.users.find((u) => u.id === ownerId);
  const setting = owner?.privacySettings?.[field] || "everyone";
  if (setting === "everyone") return true;
  if (setting === "nobody") return false;
  if (setting === "contacts") return areContacts(viewerId, ownerId);
  return true;
}
