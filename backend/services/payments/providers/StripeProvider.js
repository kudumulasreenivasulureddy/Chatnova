import { paymentConfig } from "../../../config/payments.js";

// TODO(you): Real Stripe integration.
//   1. npm install stripe   (in backend/)
//   2. Create a Stripe account (https://stripe.com) and complete their verification.
//   3. Set in backend/.env:
//        PAYMENT_PROVIDER=stripe
//        STRIPE_SECRET_KEY=sk_test_... (or sk_live_...)
//        STRIPE_WEBHOOK_SECRET=whsec_...
//   4. Uncomment `import Stripe from "stripe"` and implement the real logic below.
//
// Note: Stripe is primarily a card/international processor. For India-specific UPI,
// Razorpay is generally the more direct fit — see RazorpayProvider.js.

// import Stripe from "stripe";

function assertConfigured() {
  if (!paymentConfig.stripe.secretKey) {
    throw new Error(
      "Stripe is selected as the payment provider but STRIPE_SECRET_KEY is not set. " +
      "Add it to backend/.env, or set PAYMENT_PROVIDER=mock for local testing."
    );
  }
}

export const StripeProvider = {
  name: "stripe",

  async createPayment({ transactionId, amount, currency, note }) {
    assertConfigured();
    throw new Error(
      "StripeProvider.createPayment is scaffolded but not implemented — install the " +
      "`stripe` package and create a PaymentIntent. amount must be converted to the " +
      "smallest currency unit (e.g. paise/cents: amount * 100)."
    );
    // const stripe = new Stripe(paymentConfig.stripe.secretKey);
    // const intent = await stripe.paymentIntents.create({ amount: Math.round(amount * 100), currency: currency.toLowerCase(), metadata: { transactionId, note } });
    // return { providerPaymentId: intent.id, status: "pending", clientConfig: { clientSecret: intent.client_secret } };
  },

  async refund({ providerPaymentId, amount }) {
    assertConfigured();
    throw new Error("StripeProvider.refund is scaffolded but not implemented — see stripe.refunds.create() in the Stripe SDK docs.");
  },

  verifyWebhook({ rawBody, headers }) {
    assertConfigured();
    // Stripe's signature scheme is more involved than a plain HMAC and easy to get
    // subtly wrong by hand — use the SDK's own stripe.webhooks.constructEvent(), not a
    // hand-rolled version, consistent with "never invent your own crypto."
    throw new Error(
      "StripeProvider.verifyWebhook is not implemented — once the `stripe` package is " +
      "installed, use stripe.webhooks.constructEvent(rawBody, headers['stripe-signature'], " +
      "paymentConfig.stripe.webhookSecret) rather than hand-rolling signature verification."
    );
  },
};
