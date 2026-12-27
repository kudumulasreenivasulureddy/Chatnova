import { db } from "../../db.js";

// Prevents the classic "user double-taps Send" or "client retries after a timeout but
// the first request actually succeeded" duplicate-payment bug. The client generates a
// UUID once per payment attempt and sends it as `idempotencyKey`; if we've already seen
// that exact key, return the existing transaction instead of creating a new one.
export async function findByIdempotencyKey(key) {
  if (!key) return null;
  await db.read();
  return db.data.transactions.find((t) => t.idempotencyKey === key) || null;
}
