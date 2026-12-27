/**
 * PaymentProvider — the contract every payment provider implementation must satisfy.
 * This is the ONLY interface the rest of the app talks to (see paymentService.js,
 * refundService.js). Swapping providers means writing one new class here — nothing
 * in the routes, services, or frontend needs to change.
 *
 * @typedef {Object} CreatePaymentInput
 * @property {string} transactionId - our internal transaction id (already created, status "pending")
 * @property {number} amount - amount in the provider's convention (Razorpay: paise, Stripe: cents)
 * @property {string} currency - ISO currency code, e.g. "INR"
 * @property {string} note - optional payment description
 *
 * @typedef {Object} CreatePaymentResult
 * @property {string} providerPaymentId - the provider's own id for this payment/order
 * @property {string} status - "pending" | "processing" (never "successful" from THIS call)
 * @property {Object} clientConfig - whatever the frontend's payment widget needs, provider-specific
 *
 * @typedef {Object} RefundInput
 * @property {string} providerPaymentId
 * @property {number} amount - amount to refund; omit/null for full refund
 *
 * @typedef {Object} RefundResult
 * @property {string} providerRefundId
 * @property {string} status - "processing" | "completed" | "failed"
 *
 * @typedef {Object} WebhookVerifyInput
 * @property {Buffer} rawBody - raw unparsed request body, required for HMAC signature verification
 * @property {Object} headers
 *
 * @typedef {Object} WebhookVerifyResult
 * @property {boolean} valid
 * @property {string} eventId
 * @property {string} eventType
 * @property {string} providerPaymentId
 * @property {string} status - normalized to our internal status vocabulary
 *
 * ---
 * CRITICAL RULE: createPayment() NEVER returns "successful". A payment can only become
 * "successful" via verifyWebhook() being called from an actual provider webhook (see
 * routes/payments/webhooks.js), never from the frontend reporting success.
 */

export const PAYMENT_STATUSES = ["pending", "processing", "successful", "failed", "cancelled", "refunded"];
