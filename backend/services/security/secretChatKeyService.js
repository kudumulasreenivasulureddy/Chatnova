import { db } from "../../db.js";

// This is the "key server" half of the Secret Chat E2EE design: the server's only role
// is to relay PUBLIC keys between chat members (like a phone book), which is safe by
// design — an attacker who fully controls this server can still only see ciphertext,
// never plaintext, because private keys never leave each user's device (generated via
// the browser's Web Crypto API — see frontend/src/crypto.js).
//
// See ENCRYPTION.md at the project root for the full threat model and the one caveat
// that matters here: without a separate out-of-band verification step (a "safety number"
// comparison, like Signal/WhatsApp do), this design does not defend against a MALICIOUS
// SERVER swapping in its own public key during exchange (a man-in-the-middle at the key
// distribution step). That verification UI is flagged as a TODO — see ENCRYPTION.md.

export async function publishPublicKey(userId, chatId, publicKeyJwk) {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");
  if (!chat.isSecret) throw new Error("Not a secret chat");

  db.data.secretChatKeys ||= [];
  const existing = db.data.secretChatKeys.find((k) => k.chatId === chatId && k.userId === userId);
  if (existing) existing.publicKeyJwk = publicKeyJwk;
  else db.data.secretChatKeys.push({ chatId, userId, publicKeyJwk, updatedAt: Date.now() });

  await db.write();
  return { ok: true };
}

export async function getChatPublicKeys(userId, chatId) {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");

  db.data.secretChatKeys ||= [];
  return db.data.secretChatKeys
    .filter((k) => k.chatId === chatId)
    .map(({ userId, publicKeyJwk, updatedAt }) => ({ userId, publicKeyJwk, updatedAt }));
}
