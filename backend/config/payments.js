// Payment provider configuration. Nothing here is a real secret — every credential
// comes from process.env, and every value has a safe, non-production default so the
// app runs fully in mock mode with zero setup. See backend/.env.example for the full
// list with explanations of what to add and where to get it.

export const paymentConfig = {
  provider: process.env.PAYMENT_PROVIDER || "mock", // "mock" | "razorpay" | "stripe"
  currency: process.env.PAYMENT_CURRENCY || "INR",

  // Used by the mock provider to call back into our own webhook endpoint, exercising
  // the exact same signature-verification + idempotency code path a real provider
  // webhook would hit — see providers/MockPaymentProvider.js.
  selfBaseUrl: process.env.SELF_BASE_URL || `http://localhost:${process.env.PORT || 4000}`,
  mockWebhookSecret: process.env.MOCK_WEBHOOK_SECRET || "dev-mock-webhook-secret-change-me",

  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || "",
    keySecret: process.env.RAZORPAY_KEY_SECRET || "",
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || "",
  },
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  },
};

export function isProviderConfigured(name) {
  if (name === "mock") return true;
  if (name === "razorpay") return !!(paymentConfig.razorpay.keyId && paymentConfig.razorpay.keySecret);
  if (name === "stripe") return !!paymentConfig.stripe.secretKey;
  return false;
}

// Safety net: if PAYMENT_PROVIDER is set to a real provider but its keys are missing,
// fall back to mock rather than crash the whole app — but log loudly so it's obvious.
export function effectiveProvider() {
  if (isProviderConfigured(paymentConfig.provider)) return paymentConfig.provider;
  console.warn(
    `[payments] PAYMENT_PROVIDER="${paymentConfig.provider}" is not configured (missing keys) — ` +
    `falling back to the mock provider. See backend/.env.example.`
  );
  return "mock";
}
