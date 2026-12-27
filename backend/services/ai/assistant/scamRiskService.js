import { analyzeMessage } from "../safetyService.js";

// Builds on V3's safetyService.analyzeMessage (spamScore + reasons) rather than
// replacing it — this just adds the risk-level presentation layer spec section 10 asks
// for, plus payment/QR-specific checks and the required accuracy disclaimer.
export async function assessRisk(text, { hasPaymentRequest = false, hasQrPayload = false } = {}) {
  const base = await analyzeMessage(text);
  let score = base.spamScore;
  const reasons = [...base.reasons];

  if (hasPaymentRequest && score > 0) {
    score = Math.min(100, score + 15);
    reasons.push("Combined with a payment request — treat with extra caution");
  }
  if (hasQrPayload) {
    reasons.push("Contains a QR code — verify the recipient name shown before paying, never trust the image alone");
  }

  const level = score >= 60 ? "High" : score >= 30 ? "Medium" : "Low";

  return {
    riskLevel: level,
    riskScore: score,
    reasons,
    disclaimer: "This is an automated estimate, not a guarantee — it can miss real scams and flag safe messages. Always use your own judgment before clicking links, sharing OTPs, or sending money.",
  };
}
