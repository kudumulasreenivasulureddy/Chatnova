import { db, uuid } from "../../db.js";
import { validateAmount } from "./transactionService.js";
import { initiatePayment } from "./paymentService.js";
import { notify } from "../notifications/notificationService.js";
import { isBlockedEitherWay } from "../security/blockService.js";

const EXPIRY_PRESETS = { "1h": 3600e3, "24h": 86400e3, "7d": 7 * 86400e3, "30d": 30 * 86400e3 };

export async function createRequest(io, requesterId, { payerId, amount, note, expiry = "24h" }) {
  if (requesterId === payerId) throw new Error("You can't request money from yourself");
  await db.read();
  if (!db.data.users.find((u) => u.id === payerId)) throw new Error("User not found");
  if (await isBlockedEitherWay(requesterId, payerId)) throw new Error("You can't request money from this user");

  const validAmount = validateAmount(amount);
  const expiresAt = Date.now() + (EXPIRY_PRESETS[expiry] || EXPIRY_PRESETS["24h"]);

  const request = {
    id: uuid(), requesterId, payerId, amount: validAmount,
    note: String(note || "").slice(0, 300), expiresAt,
    status: "pending", transactionId: null, createdAt: Date.now(),
  };
  db.data.paymentRequests.push(request);
  await db.write();

  await notify(io, payerId, {
    type: "payment:request", title: "Payment request",
    body: `Someone requested ₹${validAmount}${note ? ` — ${note}` : ""}`, data: { requestId: request.id },
  });

  return request;
}

export async function listRequests(userId, { direction } = {}) {
  await db.read();
  await sweepExpiredRequests();
  let items = db.data.paymentRequests.filter((r) => r.requesterId === userId || r.payerId === userId);
  if (direction === "sent") items = items.filter((r) => r.requesterId === userId);
  if (direction === "received") items = items.filter((r) => r.payerId === userId);
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function cancelRequest(userId, requestId) {
  await db.read();
  const req = db.data.paymentRequests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found");
  if (req.requesterId !== userId) throw new Error("Only the requester can cancel this");
  if (req.status !== "pending") throw new Error("Only pending requests can be cancelled");

  req.status = "cancelled";
  await db.write();
  return req;
}

export async function rejectRequest(userId, requestId) {
  await db.read();
  const req = db.data.paymentRequests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found");
  if (req.payerId !== userId) throw new Error("Only the payer can reject this");
  if (req.status !== "pending") throw new Error("Request is no longer pending");

  req.status = "rejected";
  await db.write();
  return req;
}

// Payer accepts -> pays. Reuses the exact same payment flow as a normal send (still
// goes through provider + webhook before being marked successful — accepting a request
// does not itself move money).
export async function payRequest(io, userId, requestId, { idempotencyKey, simulateOutcome }) {
  await db.read();
  const req = db.data.paymentRequests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found");
  if (req.payerId !== userId) throw new Error("Only the payer can pay this request");
  if (req.status !== "pending") throw new Error("Request is no longer pending");
  if (req.expiresAt < Date.now()) { req.status = "expired"; await db.write(); throw new Error("Request has expired"); }

  const { transaction, clientConfig } = await initiatePayment(userId, {
    receiverId: req.requesterId, amount: req.amount, note: req.note,
    idempotencyKey, simulateOutcome, meta: { paymentRequestId: req.id },
  });

  // NOTE: status stays "pending" here — it only becomes "paid" once finalizePayment()
  // in paymentService.js confirms the transaction actually succeeded via webhook.
  req.transactionId = transaction.id;
  await db.write();

  return { transaction, clientConfig };
}

export async function sweepExpiredRequests() {
  await db.read();
  const now = Date.now();
  const due = db.data.paymentRequests.filter((r) => r.status === "pending" && r.expiresAt < now);
  if (due.length === 0) return [];
  due.forEach((r) => { r.status = "expired"; });
  await db.write();
  return due;
}
