import { db, uuid } from "../../db.js";
import { getProviderByName } from "./providers/providerFactory.js";
import { finalizePayment } from "./paymentService.js";
import { processRefundWebhook } from "./refundService.js";

export class WebhookError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Processes an incoming webhook request. This is the ONLY place in the entire payments
 * module allowed to move a transaction to "successful" — routes/payments/webhooks.js
 * calls this and nothing else touches transaction status based on network input.
 *
 * Enforces, in order:
 *   1. Signature verification (per-provider)
 *   2. Idempotency (duplicate webhook deliveries — providers explicitly warn these
 *      happen — are detected and skipped, not reprocessed)
 *   3. Status update via the normal transactionService/paymentService path
 */
export async function handleWebhook(io, providerName, { rawBody, headers }) {
  const provider = getProviderByName(providerName);
  const verification = provider.verifyWebhook({ rawBody, headers });

  if (!verification.valid) {
    console.warn(`[webhook] ${providerName}: signature verification failed`);
    throw new WebhookError("Invalid signature", 401);
  }

  await db.read();
  db.data.webhookEvents ||= [];

  const already = db.data.webhookEvents.find((e) => e.provider === providerName && e.eventId === verification.eventId);
  if (already) {
    console.log(`[webhook] ${providerName}: duplicate event ${verification.eventId} ignored (idempotency)`);
    return { duplicate: true, eventId: verification.eventId };
  }

  const eventRecord = {
    id: uuid(), provider: providerName, eventId: verification.eventId, type: verification.eventType,
    payload: JSON.parse(rawBody.toString("utf-8")), receivedAt: Date.now(), processedAt: null,
  };
  db.data.webhookEvents.push(eventRecord);
  await db.write();

  if (verification.eventType === "refund.updated") {
    await processRefundWebhook(io, verification);
  } else {
    const txn = db.data.transactions.find((t) => t.providerPaymentId === verification.providerPaymentId);
    if (!txn) {
      console.warn(`[webhook] ${providerName}: no transaction found for providerPaymentId ${verification.providerPaymentId}`);
    } else {
      await finalizePayment(io, txn.id, verification.status);
    }
  }

  eventRecord.processedAt = Date.now();
  await db.write();

  return { duplicate: false, eventId: verification.eventId };
}
