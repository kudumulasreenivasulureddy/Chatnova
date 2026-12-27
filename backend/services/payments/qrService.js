import { db } from "../../db.js";

// QR payloads intentionally carry NO sensitive payment secrets — no tokens, no provider
// keys, nothing reusable for anything but identifying who/what to pay. Scanning a QR
// only pre-fills the send-money screen; the actual charge still goes through the normal
// initiatePayment() -> provider -> webhook flow, so a malicious/tampered QR can at most
// mislead a user about the recipient (mitigated by always showing the resolved
// recipient's name before confirming), never silently move money on its own.

const QR_VERSION = "pc1";

export async function generatePersonalQR(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");

  const payload = { v: QR_VERSION, type: "pay_user", userId: user.id, name: user.name };
  return { payload: JSON.stringify(payload), displayName: user.name };
}

export async function generateRequestQR(userId, amount, note) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");

  const payload = { v: QR_VERSION, type: "pay_request", userId: user.id, name: user.name, amount: Number(amount) || null, note: note || "" };
  return { payload: JSON.stringify(payload), displayName: user.name };
}

export async function decodeQR(rawPayload) {
  let parsed;
  try { parsed = JSON.parse(rawPayload); }
  catch { throw new Error("Unrecognized QR code"); }

  if (parsed.v !== QR_VERSION || !["pay_user", "pay_request"].includes(parsed.type)) {
    throw new Error("This doesn't look like a Chatnova payment QR code");
  }

  await db.read();
  const user = db.data.users.find((u) => u.id === parsed.userId);
  if (!user) throw new Error("Recipient no longer exists");

  // Always resolve the CURRENT name from the DB rather than trusting the name embedded
  // in the QR payload (which could be stale or spoofed if an image were edited).
  return {
    userId: user.id, name: user.name, avatarColor: user.avatarColor,
    suggestedAmount: parsed.amount || null, suggestedNote: parsed.note || "",
  };
}
