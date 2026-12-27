import { db } from "../../db.js";
import { createRequest } from "./requestService.js";
import { requestRefund } from "./refundService.js";

function assertStaffOrOwner(business, userId) {
  if (business.ownerId !== userId && !business.staffIds?.includes(userId)) {
    throw new Error("Not authorized for this business");
  }
}

// A business "requesting payment" from a customer reuses the exact same payment-request
// flow as a person-to-person request — this function just adds business-specific fields
// (orderId) on top, rather than building a parallel payment-request system.
export async function requestCustomerPayment(io, userId, businessId, { customerUserId, amount, note, orderId, expiry }) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  assertStaffOrOwner(business, userId);

  const request = await createRequest(io, business.ownerId, { payerId: customerUserId, amount, note, expiry });
  const stored = db.data.paymentRequests.find((r) => r.id === request.id);
  stored.businessId = businessId;
  stored.orderId = orderId || null;
  await db.write();

  return stored;
}

export async function listBusinessTransactions(userId, businessId, filters) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  assertStaffOrOwner(business, userId);

  let items = db.data.transactions.filter((t) => t.businessId === businessId);
  if (filters?.status) items = items.filter((t) => t.status === filters.status);
  items.sort((a, b) => b.createdAt - a.createdAt);
  return items;
}

export async function getOrderPaymentStatus(userId, businessId, orderId) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  assertStaffOrOwner(business, userId);

  // Never auto-mark an order as paid — reads whatever the transaction's real
  // (webhook-verified) status is, same source of truth as everything else.
  const txn = db.data.transactions.find((t) => t.businessId === businessId && t.orderId === orderId);
  return txn ? { orderId, status: txn.status, transactionId: txn.id, amount: txn.amount } : { orderId, status: "unpaid", transactionId: null };
}

export async function refundCustomer(userId, businessId, transactionId, { amount, reason }) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  assertStaffOrOwner(business, userId);

  const txn = db.data.transactions.find((t) => t.id === transactionId);
  if (!txn || txn.businessId !== businessId) throw new Error("Transaction not found for this business");

  // requestRefund() itself re-checks that the caller is sender/receiver of the
  // transaction — business transactions have receiverId === business.ownerId, so call
  // as the owner to satisfy that check while still gating staff access above.
  return requestRefund(business.ownerId, transactionId, { amount, reason });
}
