import { db, uuid } from "../../db.js";
import { validateAmount } from "./transactionService.js";
import { initiatePayment } from "./paymentService.js";
import { notify, notifyMany } from "../notifications/notificationService.js";

export async function createSplitBill(io, creatorId, { title, totalAmount, participantUserIds, splitType = "equal", customAmounts }) {
  if (!title?.trim()) throw new Error("Bill title is required");
  const validTotal = validateAmount(totalAmount);
  if (!participantUserIds?.length) throw new Error("At least one participant is required");

  await db.read();
  const allParticipants = Array.from(new Set([creatorId, ...participantUserIds]));
  for (const id of allParticipants) {
    if (!db.data.users.find((u) => u.id === id)) throw new Error(`User ${id} not found`);
  }

  let participants;
  if (splitType === "custom") {
    if (!customAmounts || Object.keys(customAmounts).length !== allParticipants.length) {
      throw new Error("Custom split requires an amount for every participant");
    }
    const sum = Object.values(customAmounts).reduce((a, b) => a + Number(b), 0);
    if (Math.abs(sum - validTotal) > 0.05) throw new Error(`Custom amounts (₹${sum}) must add up to the total (₹${validTotal})`);
    participants = allParticipants.map((userId) => ({
      userId, amount: Math.round(Number(customAmounts[userId]) * 100) / 100,
      paid: userId === creatorId, transactionId: null,
    }));
  } else {
    // Equal split: divide evenly, put any leftover paise on the creator so the total
    // always reconciles exactly (avoids the classic ₹1000/3 = ₹333.33... rounding bug).
    const share = Math.floor((validTotal / allParticipants.length) * 100) / 100;
    const remainder = Math.round((validTotal - share * allParticipants.length) * 100) / 100;
    participants = allParticipants.map((userId, i) => ({
      userId, amount: i === 0 ? share + remainder : share,
      paid: userId === creatorId, transactionId: null,
    }));
  }

  const bill = {
    id: uuid(), creatorId, title: title.trim(), totalAmount: validTotal,
    participants, settled: false, createdAt: Date.now(),
  };
  db.data.splitBills.push(bill);
  await db.write();

  await notifyMany(io, participantUserIds.filter((id) => id !== creatorId), {
    type: "split:invited", title: "Bill split with you",
    body: `You owe money for "${bill.title}"`, data: { billId: bill.id },
  });

  return bill;
}

function withNames(bill) {
  return {
    ...bill,
    participants: bill.participants.map((p) => ({ ...p, name: db.data.users.find((u) => u.id === p.userId)?.name || "Unknown" })),
  };
}

export async function getSplitBill(userId, billId) {
  await db.read();
  const bill = db.data.splitBills.find((b) => b.id === billId);
  if (!bill) throw new Error("Bill not found");
  if (!bill.participants.some((p) => p.userId === userId)) throw new Error("Not authorized to view this bill");
  return withNames(bill);
}

export async function listMySplitBills(userId) {
  await db.read();
  return db.data.splitBills
    .filter((b) => b.participants.some((p) => p.userId === userId))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(withNames);
}

export async function paySplitShare(io, userId, billId, { idempotencyKey, simulateOutcome }) {
  await db.read();
  const bill = db.data.splitBills.find((b) => b.id === billId);
  if (!bill) throw new Error("Bill not found");
  const share = bill.participants.find((p) => p.userId === userId);
  if (!share) throw new Error("You aren't a participant in this bill");
  if (share.paid) throw new Error("You've already paid your share");

  const { transaction, clientConfig } = await initiatePayment(userId, {
    receiverId: bill.creatorId, amount: share.amount, note: `Split: ${bill.title}`,
    idempotencyKey, simulateOutcome, meta: { splitBillId: bill.id },
  });

  share.transactionId = transaction.id;
  await db.write();
  return { transaction, clientConfig };
}

export async function markShareSettled(billId, userId) {
  await db.read();
  const bill = db.data.splitBills.find((b) => b.id === billId);
  if (!bill) return;
  const share = bill.participants.find((p) => p.userId === userId);
  if (share) share.paid = true;

  bill.settled = bill.participants.every((p) => p.paid);
  await db.write();
}

export async function sendReminder(io, creatorId, billId, targetUserId) {
  await db.read();
  const bill = db.data.splitBills.find((b) => b.id === billId);
  if (!bill) throw new Error("Bill not found");
  if (bill.creatorId !== creatorId) throw new Error("Only the bill creator can send reminders");
  const share = bill.participants.find((p) => p.userId === targetUserId);
  if (!share || share.paid) throw new Error("Nothing to remind — already paid or not a participant");

  await notify(io, targetUserId, {
    type: "split:reminder", title: "Payment reminder",
    body: `You still owe ₹${share.amount} for "${bill.title}"`, data: { billId: bill.id },
  });
  return { ok: true };
}
