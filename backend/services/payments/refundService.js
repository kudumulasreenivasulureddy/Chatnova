import { db, uuid } from "../../db.js";
import { getPaymentProvider } from "./providers/providerFactory.js";
import { notify } from "../notifications/notificationService.js";

export async function requestRefund(userId, transactionId, { amount, reason }) {
  await db.read();
  const txn = db.data.transactions.find((t) => t.id === transactionId);
  if (!txn) throw new Error("Transaction not found");

  // Authorization: only the original receiver (refunding money they received) or the
  // sender (requesting their money back) may initiate — never any arbitrary user.
  if (txn.senderId !== userId && txn.receiverId !== userId) throw new Error("Not authorized to refund this transaction");
  if (txn.status !== "successful") throw new Error("Only successful transactions can be refunded");

  const refundAmount = amount ? Math.min(Number(amount), txn.amount) : txn.amount;
  if (refundAmount <= 0) throw new Error("Invalid refund amount");

  const refund = {
    id: uuid(), transactionId, amount: refundAmount,
    status: "requested", reason: String(reason || "").slice(0, 300),
    requestedBy: userId, createdAt: Date.now(), processedAt: null,
  };
  db.data.refunds.push(refund);
  await db.write();

  // Kick off the actual provider-side refund. Actual execution — real money movement —
  // is the configured provider's job, not something this app does itself.
  try {
    const provider = getPaymentProvider(txn.provider);
    const result = await provider.refund({ providerPaymentId: txn.providerPaymentId, amount: refundAmount });
    refund.status = result.status === "completed" ? "completed" : "processing";
    refund.providerRefundId = result.providerRefundId;
  } catch (e) {
    refund.status = "failed";
    refund.error = e.message;
  }
  refund.processedAt = Date.now();
  await db.write();

  if (refund.status === "completed") {
    await updateTransactionAfterRefund(transactionId, refundAmount);
  }

  return refund;
}

async function updateTransactionAfterRefund(transactionId, amount) {
  await db.read();
  const txn = db.data.transactions.find((t) => t.id === transactionId);
  if (!txn) return;
  txn.status = "refunded";
  txn.refundedAmount = (txn.refundedAmount || 0) + amount;
  txn.updatedAt = Date.now();
  await db.write();
}

// Called by webhookService when a provider sends a refund-status webhook (async refunds).
export async function processRefundWebhook(io, verification) {
  await db.read();
  const refund = db.data.refunds.find((r) => r.providerRefundId === verification.providerRefundId);
  if (!refund) return;

  refund.status = verification.status;
  refund.processedAt = Date.now();
  await db.write();

  if (verification.status === "completed") {
    await updateTransactionAfterRefund(refund.transactionId, refund.amount);
    const txn = db.data.transactions.find((t) => t.id === refund.transactionId);
    if (txn) {
      await notify(io, txn.senderId, {
        type: "payment:refunded", title: "Refund completed",
        body: `₹${refund.amount} refunded`, data: { transactionId: txn.id },
      });
    }
  }
}

export async function listRefunds(userId, transactionId) {
  await db.read();
  const txn = db.data.transactions.find((t) => t.id === transactionId);
  if (!txn || (txn.senderId !== userId && txn.receiverId !== userId)) throw new Error("Not authorized");
  return db.data.refunds.filter((r) => r.transactionId === transactionId).sort((a, b) => b.createdAt - a.createdAt);
}
