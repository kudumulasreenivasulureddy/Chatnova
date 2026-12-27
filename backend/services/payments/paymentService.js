import { db } from "../../db.js";
import { getPaymentProvider } from "./providers/providerFactory.js";
import { createTransaction, getTransaction, updateTransactionStatus, validateAmount } from "./transactionService.js";
import { findByIdempotencyKey } from "./idempotency.js";
import { notify } from "../notifications/notificationService.js";
import { isBlockedEitherWay } from "../security/blockService.js";
import { effectiveProvider } from "../../config/payments.js";

/**
 * Step 1 of send-money: create a PENDING transaction + ask the provider to start a
 * payment. Returns whatever the frontend's payment widget needs (clientConfig) to
 * actually collect payment — this does NOT move money or mark anything successful.
 */
export async function initiatePayment(senderId, { receiverId, amount, note, idempotencyKey, simulateOutcome, businessId, orderId, meta }) {
  if (senderId === receiverId) throw new Error("You can't send money to yourself");

  await db.read();
  const receiver = db.data.users.find((u) => u.id === receiverId);
  if (!receiver) throw new Error("Recipient not found");
  if (await isBlockedEitherWay(senderId, receiverId)) throw new Error("You can't send money to this user");

  // Idempotency: if this exact attempt was already made, return the existing transaction
  // rather than creating (and potentially double-charging for) a new one.
  const existing = await findByIdempotencyKey(idempotencyKey);
  if (existing) return { transaction: existing, clientConfig: { alreadyExists: true } };

  const validAmount = validateAmount(amount); // server recomputes/validates — never trusts the client's final figure blindly
  const provider = getPaymentProvider();

  const txn = await createTransaction({
    idempotencyKey, senderId, receiverId, amount: validAmount, type: "send",
    note, businessId, orderId, provider: provider.name, meta,
  });

  const result = await provider.createPayment({
    transactionId: txn.id, amount: validAmount, currency: txn.currency, note,
    simulateOutcome, // only meaningful for the mock provider; real providers ignore unknown fields
  });

  await updateTransactionStatus(txn.id, "processing", { providerPaymentId: result.providerPaymentId });

  return { transaction: { ...txn, status: "processing", providerPaymentId: result.providerPaymentId }, clientConfig: result.clientConfig };
}

/**
 * Lets the frontend poll "what's the status right now" (e.g. for a "Processing…"
 * screen) — reads the current DB status, which only the webhook handler is allowed to
 * change to "successful"/"failed". See routes/payments/webhooks.js and webhookService.js.
 */
export async function getPaymentStatus(userId, transactionId) {
  return getTransaction(userId, transactionId);
}

// Called by webhookService once a provider webhook is verified — this is the ONLY
// legitimate path to "successful". Fires the relevant notification on completion.
export async function finalizePayment(io, transactionId, status) {
  const txn = await updateTransactionStatus(transactionId, status);
  if (status === "successful") {
    await notify(io, txn.receiverId, {
      type: "payment:received", title: "Payment received",
      body: `You received ₹${txn.amount}${txn.note ? ` — ${txn.note}` : ""}`, data: { transactionId: txn.id },
    });
    await notify(io, txn.senderId, {
      type: "payment:sent", title: "Payment sent",
      body: `₹${txn.amount} sent successfully`, data: { transactionId: txn.id },
    });

    // Only on VERIFIED success do we mark a linked payment request as paid, or a
    // split-bill share as settled — never at initiation time.
    if (txn.meta?.paymentRequestId) {
      await db.read();
      const req = db.data.paymentRequests.find((r) => r.id === txn.meta.paymentRequestId);
      if (req) { req.status = "paid"; await db.write(); }
    }
    if (txn.meta?.splitBillId) {
      const { markShareSettled } = await import("./splitBillService.js");
      await markShareSettled(txn.meta.splitBillId, txn.senderId);
    }
  } else if (status === "failed") {
    await notify(io, txn.senderId, {
      type: "payment:failed", title: "Payment failed",
      body: `Your payment of ₹${txn.amount} could not be completed`, data: { transactionId: txn.id },
    });
  }
  return txn;
}

export function currentProviderInfo() {
  return { provider: effectiveProvider(), testMode: effectiveProvider() === "mock" };
}
