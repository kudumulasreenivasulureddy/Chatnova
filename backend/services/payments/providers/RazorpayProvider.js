import crypto from "crypto";
import { paymentConfig } from "../../../config/payments.js";

// TODO(you): Real Razorpay integration.
//   1. npm install razorpay   (in backend/)
//   2. Create a Razorpay account (https://razorpay.com) and complete their KYC —
//      required by Indian payment regulations before accepting real money.
//   3. Set in backend/.env:
//        PAYMENT_PROVIDER=razorpay
//        RAZORPAY_KEY_ID=...
//        RAZORPAY_KEY_SECRET=...
//        RAZORPAY_WEBHOOK_SECRET=...   (from Razorpay Dashboard -> Webhooks, after you
//                                        register https://your-domain.com/api/payments/webhooks/razorpay)
//   4. Uncomment `import Razorpay from "razorpay"` and implement the real logic below.
// Until then, config/payments.js automatically falls back to the mock provider.

// import Razorpay from "razorpay";

function assertConfigured() {
  if (!paymentConfig.razorpay.keyId || !paymentConfig.razorpay.keySecret) {
    throw new Error(
      "Razorpay is selected as the payment provider but RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET " +
      "are not set. Add them to backend/.env, or set PAYMENT_PROVIDER=mock for local testing."
    );
  }
}

export const RazorpayProvider = {
  name: "razorpay",

  async createPayment({ transactionId, amount, currency, note }) {
    assertConfigured();
    throw new Error(
      "RazorpayProvider.createPayment is scaffolded but not implemented — install the " +
      "`razorpay` package and implement order creation (razorpay.orders.create). amount " +
      "must be converted to paise (amount * 100) per Razorpay's API convention."
    );
    // Real implementation sketch, once the SDK is installed:
    // const instance = new Razorpay({ key_id: paymentConfig.razorpay.keyId, key_secret: paymentConfig.razorpay.keySecret });
    // const order = await instance.orders.create({ amount: Math.round(amount * 100), currency, receipt: transactionId, notes: { note } });
    // return { providerPaymentId: order.id, status: "pending", clientConfig: { key: paymentConfig.razorpay.keyId, order_id: order.id, amount: order.amount, currency } };
  },

  async refund({ providerPaymentId, amount }) {
    assertConfigured();
    throw new Error("RazorpayProvider.refund is scaffolded but not implemented — see instance.payments.refund() in the Razorpay SDK docs.");
  },

  verifyWebhook({ rawBody, headers }) {
    assertConfigured();
    const signature = headers["x-razorpay-signature"];
    const expected = crypto.createHmac("sha256", paymentConfig.razorpay.webhookSecret).update(rawBody).digest("hex");
    if (signature !== expected) return { valid: false };

    JSON.parse(rawBody.toString("utf-8"));
    // TODO(you): map Razorpay's actual webhook payload shape (payload.event,
    // payload.payload.payment.entity, etc.) to our normalized
    // { eventId, eventType, providerPaymentId, status, transactionId } shape.
    throw new Error("RazorpayProvider.verifyWebhook signature check passed, but event-shape mapping is not implemented yet.");
  },
};
