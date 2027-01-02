import { db, uuid, withDbLock } from "../db.js";

// Normalize to the same 10-digit format `users.phone` is stored in (see routes/auth.js —
// phone is stored digits-only, no country code, no spaces/dashes).
function normalizePhone(raw) {
  return String(raw || "").replace(/\D/g, "").slice(-10);
}

export async function addContact(ownerId, { name, phone }) {
  const cleanName = String(name || "").trim();
  const cleanPhone = normalizePhone(phone);
  if (!cleanName) throw new Error("Contact name is required");
  if (cleanPhone.length !== 10) throw new Error("Enter a valid 10-digit phone number");

  return withDbLock(async () => {
    await db.read();
    db.data.contacts ||= [];
    const dup = db.data.contacts.find((c) => c.ownerId === ownerId && c.phone === cleanPhone);
    if (dup) { dup.name = cleanName; await db.write(); return dup; }

    const contact = { id: uuid(), ownerId, name: cleanName, phone: cleanPhone, createdAt: Date.now() };
    db.data.contacts.push(contact);
    await db.write();
    return contact;
  });
}

export async function deleteContact(ownerId, contactId) {
  return withDbLock(async () => {
    await db.read();
    db.data.contacts ||= [];
    const idx = db.data.contacts.findIndex((c) => c.id === contactId && c.ownerId === ownerId);
    if (idx === -1) throw new Error("Contact not found");
    db.data.contacts.splice(idx, 1);
    await db.write();
  });
}

// Returns the owner's saved contacts split into:
//   onApp     — matched against a registered user (excluding the owner themself) —
//               these are the only people startChatWithContact() will work for
//   notOnApp  — saved but no matching registered user yet
export async function listContacts(ownerId) {
  await db.read();
  const mine = db.data.contacts.filter((c) => c.ownerId === ownerId);
  const onApp = [];
  const notOnApp = [];
  for (const c of mine) {
    const user = db.data.users.find((u) => u.phone === c.phone && u.id !== ownerId);
    if (user) {
      onApp.push({ contactId: c.id, savedName: c.name, phone: c.phone, userId: user.id, name: user.name, avatarColor: user.avatarColor, avatarUrl: user.avatarUrl, status: user.status });
    } else {
      notOnApp.push({ contactId: c.id, savedName: c.name, phone: c.phone });
    }
  }
  onApp.sort((a, b) => a.savedName.localeCompare(b.savedName));
  notOnApp.sort((a, b) => a.savedName.localeCompare(b.savedName));
  return { onApp, notOnApp };
}

// Gets-or-creates the 1:1 chat with a saved contact, the same "reuse the existing chat
// system" pattern routes/business/index.js uses for "Contact business".
export async function startChatWithContact(ownerId, contactId) {
  return withDbLock(async () => {
    await db.read();
    const contact = (db.data.contacts || []).find((c) => c.id === contactId && c.ownerId === ownerId);
    if (!contact) throw new Error("Contact not found");
    const user = db.data.users.find((u) => u.phone === contact.phone && u.id !== ownerId);
    if (!user) throw new Error("This contact hasn't joined Chatnova yet");

    let chat = db.data.chats.find(
      (c) => c.type === "personal" && c.members.includes(ownerId) && c.members.includes(user.id)
    );
    let created = false;
    if (!chat) {
      chat = { id: uuid(), type: "personal", members: [ownerId, user.id], createdAt: Date.now(), hiddenBy: [], isSecret: false, disappearing: { enabled: false, durationMs: null } };
      db.data.chats.push(chat);
      await db.write();
      created = true;
    }
    return { chatId: chat.id, created, members: chat.members };
  });
}
