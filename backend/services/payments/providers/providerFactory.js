import { effectiveProvider } from "../../../config/payments.js";
import { MockPaymentProvider } from "./MockPaymentProvider.js";
import { RazorpayProvider } from "./RazorpayProvider.js";
import { StripeProvider } from "./StripeProvider.js";

const PROVIDERS = {
  mock: MockPaymentProvider,
  razorpay: RazorpayProvider,
  stripe: StripeProvider,
};

// The ONLY function in the payments module that knows concrete provider classes exist.
// Every service calls this instead of importing a provider directly — that's what makes
// swapping providers a one-file config change rather than a rewrite.
export function getPaymentProvider(providerName) {
  const name = providerName || effectiveProvider();
  const provider = PROVIDERS[name];
  if (!provider) throw new Error(`Unknown payment provider: ${name}`);
  return provider;
}

export function getProviderByName(name) {
  const provider = PROVIDERS[name];
  if (!provider) throw new Error(`Unknown payment provider: ${name}`);
  return provider;
}
