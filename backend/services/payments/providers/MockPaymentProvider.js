import crypto from "crypto";
import { paymentConfig } from "../../../config/payments.js";

// Mock provider for local development/testing — clearly separated from production logic.
// It deliberately calls back through the REAL HTTP webhook endpoint
// (routes/payments/webhooks.js) with a signed payload, so the exact same
// signature-verification + idempotency + "never trust the frontend" code path that a
// real Razorpay/Stripe webhook would exercise gets tested end-to-end, even in mock mode.
//
// Outcome controlled by `simulateOutcome`: "success" | "failure" | "cancelled" |
// "pending" (never resolves — for testing pending-state UI) | "duplicate" (fires the
// same webhook twice, for testing idempotency).

function sign(payload) {
  return crypto.createHmac("sha256", paymentConfig.mockWebhookSecret).update(JSON.stringify(payload)).digest("hex");
}

export const MockPaymentProvider = {
  name: "mock",

  async createPayment({ transactionId, amount, currency, note, simulateOutcome = "success" }) {
    const providerPaymentId = "mock_pay_" + crypto.randomUUID().slice(0, 12);

    if (simulateOutcome !== "pending") {
      setTimeout(() => sendSimulatedWebhook({ transactionId, providerPaymentId, amount, currency, simulateOutcome }), 1500);
      if (simulateOutcome === "duplicate") {
        setTimeout(() => sendSimulatedWebhook({ transactionId, providerPaymentId, amount, currency, simulateOutcome: "success" }), 3000);
      }
    }

    return {
      providerPaymentId,
      status: "pending",
      clientConfig: { mock: true, transactionId, providerPaymentId, simulateOutcome },
    };
  },

  async refund({ providerPaymentId, amount }) {
    return {
      providerRefundId: "mock_refund_" + crypto.randomUUID().slice(0, 12),
      status: "completed",
      amount,
    };
  },

  verifyWebhook({ rawBody, headers }) {
    const signature = headers["x-mock-signature"];
    const payload = JSON.parse(rawBody.toString("utf-8"));
    const expected = sign(payload.data);

    if (signature !== expected) return { valid: false };
    return {
      valid: true,
      eventId: payload.eventId,
      eventType: payload.type,
      providerPaymentId: payload.data.providerPaymentId,
      status: payload.data.status,
      transactionId: payload.data.transactionId,
    };
  },
};

async function sendSimulatedWebhook({ transactionId, providerPaymentId, amount, currency, simulateOutcome }) {
  const statusMap = { success: "successful", failure: "failed", cancelled: "cancelled", duplicate: "successful" };
  const data = { transactionId, providerPaymentId, amount, currency, status: statusMap[simulateOutcome] || "failed" };
  const payload = { eventId: "mock_evt_" + crypto.randomUUID(), type: "payment.updated", data };
  const signature = sign(data);

  try {
    await fetch(`${paymentConfig.selfBaseUrl}/api/payments/webhooks/mock`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-mock-signature": signature },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    console.error("[MockPaymentProvider] simulated webhook delivery failed:", e.message);
  }
}
