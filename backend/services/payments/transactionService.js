import { db, uuid } from "../../db.js";
import { PAYMENT_STATUSES } from "./providers/PaymentProvider.js";

const MAX_AMOUNT = 200000; // ₹2,00,000 — a sane sanity cap; adjust for your real use case.
                            // TODO(you): production limits are typically also constrained by
                            // your payment provider's per-transaction limits and your own
                            // risk/compliance policy — this is a basic guard, not a compliance control.

export function validateAmount(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) throw new Error("Amount must be a positive number");
  if (n > MAX_AMOUNT) throw new Error(`Amount exceeds the maximum allowed (₹${MAX_AMOUNT})`);
  // The server is the authority on the final amount — never trust a frontend-supplied
  // string with more precision or a different value entirely.
  return Math.round(n * 100) / 100;
}

export async function createTransaction({
  idempotencyKey, senderId, receiverId, amount, currency = "INR", type,
  note = "", referenceId = null, businessId = null, orderId = null, provider, meta = null,
}) {
  const validAmount = validateAmount(amount);
  await db.read();

  const txn = {
    id: uuid(),
    idempotencyKey: idempotencyKey || null,
    senderId, receiverId, amount: validAmount, currency,
    status: "pending",
    provider, method: null,
    note: String(note).slice(0, 300), // basic input validation: cap note length
    referenceId, type, businessId, orderId, meta,
    providerPaymentId: null,
    createdAt: Date.now(), updatedAt: Date.now(), processedAt: null,
  };
  db.data.transactions.push(txn);
  await db.write();
  return txn;
}

export async function updateTransactionStatus(transactionId, status, extra = {}) {
  if (!PAYMENT_STATUSES.includes(status)) throw new Error(`Invalid status: ${status}`);
  await db.read();
  const txn = db.data.transactions.find((t) => t.id === transactionId);
  if (!txn) throw new Error("Transaction not found");

  txn.status = status;
  txn.updatedAt = Date.now();
  if (["successful", "failed", "cancelled", "refunded"].includes(status)) txn.processedAt = Date.now();
  Object.assign(txn, extra);

  await db.write();
  return txn;
}

export async function getTransaction(userId, transactionId) {
  await db.read();
  const txn = db.data.transactions.find((t) => t.id === transactionId);
  if (!txn) throw new Error("Transaction not found");
  // IDOR guard: only sender/receiver (or business staff for business transactions) may view it.
  const isParty = txn.senderId === userId || txn.receiverId === userId;
  const isBizStaff = txn.businessId && db.data.businesses.find((b) => b.id === txn.businessId)?.staffIds?.includes(userId);
  if (!isParty && !isBizStaff) throw new Error("Not authorized to view this transaction");
  return txn;
}

export async function listTransactions(userId, { status, type, from, to, q, page = 1, limit = 20 } = {}) {
  await db.read();
  let items = db.data.transactions.filter((t) => t.senderId === userId || t.receiverId === userId);

  if (status) items = items.filter((t) => t.status === status);
  if (type) items = items.filter((t) => t.type === type);
  if (from) items = items.filter((t) => t.createdAt >= new Date(from).getTime());
  if (to) items = items.filter((t) => t.createdAt <= new Date(to).getTime());
  if (q) {
    const lower = q.toLowerCase();
    items = items.filter((t) => t.note?.toLowerCase().includes(lower) || t.referenceId?.toLowerCase().includes(lower) || t.id.includes(lower));
  }

  items.sort((a, b) => b.createdAt - a.createdAt);
  const total = items.length;
  const start = (page - 1) * limit;
  return { results: items.slice(start, start + limit), total, page, limit };
}

function nameOf(userId) {
  return db.data.users.find((u) => u.id === userId)?.name || "Unknown";
}

export function withNames(txn) {
  return { ...txn, senderName: nameOf(txn.senderId), receiverName: nameOf(txn.receiverId) };
}
