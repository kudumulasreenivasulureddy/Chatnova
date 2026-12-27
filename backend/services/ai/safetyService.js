import { complete } from "./aiProvider.js";

/* ============================================================
   Spam & Scam Detection
============================================================ */
const SUSPICIOUS_LINK_RE = /\b(bit\.ly|tinyurl|t\.co|shorturl|[a-z0-9-]+\.(xyz|top|click|country|gq|ml|tk))\b/i;
const SCAM_KEYWORDS = [
  "won", "winner", "lottery", "claim your prize", "urgent", "verify your account",
  "bank pin", "otp share", "share your otp", "click here", "act now", "limited time",
  "congratulations you", "free gift", "tax refund", "your account will be suspended",
];
const PHISHING_KEYWORDS = ["verify your account", "confirm your password", "update your kyc", "login to secure"];

export async function analyzeMessage(text) {
  if (!text?.trim()) return { spamScore: 0, isSuspicious: false, reasons: [], suspiciousLinks: [] };

  const lower = text.toLowerCase();
  const reasons = [];
  let score = 0;

  const linkMatches = text.match(new RegExp(SUSPICIOUS_LINK_RE, "gi")) || [];
  if (linkMatches.length) { score += 40; reasons.push("Contains a shortened/suspicious link"); }

  const kwHits = SCAM_KEYWORDS.filter((k) => lower.includes(k));
  if (kwHits.length) { score += Math.min(40, kwHits.length * 15); reasons.push(`Scam-pattern language: "${kwHits[0]}"`); }

  const phishHits = PHISHING_KEYWORDS.filter((k) => lower.includes(k));
  if (phishHits.length) { score += 30; reasons.push("Looks like a phishing/credential request"); }

  if (/\b(send money|transfer|urgent(ly)? need)\b/i.test(text) && /\b(friend|help|emergency)\b/i.test(text)) {
    score += 20; reasons.push("Emergency-money-request pattern (common impersonation scam)");
  }

  score = Math.min(100, score);

  // Optional AI pass adds a qualitative check on top of the rule-based score —
  // never REPLACES it, so detection still works with zero API key.
  if (score > 0 || lower.length > 20) {
    const aiText = await complete({
      system: 'Rate this message\'s scam/phishing risk as JSON only: {"aiRiskBoost": 0-30, "note": "short reason or empty string"}. JSON only.',
      prompt: text,
      maxTokens: 60,
    });
    if (aiText) {
      try {
        const parsed = JSON.parse(aiText);
        score = Math.min(100, score + (parsed.aiRiskBoost || 0));
        if (parsed.note) reasons.push(parsed.note);
      } catch { /* ignore malformed AI output */ }
    }
  }

  return {
    spamScore: score,
    isSuspicious: score >= 40,
    reasons,
    suspiciousLinks: linkMatches,
  };
}

/* ============================================================
   Message Classification
============================================================ */
const CATEGORY_RULES = [
  { category: "OTP", re: /\b(otp|one.time password|verification code)\b/i },
  { category: "Finance", re: /\b(payment|invoice|bank|upi|₹|transferred|debited|credited|salary)\b/i },
  { category: "Shopping", re: /\b(order|delivery|cart|shipped|tracking|discount|sale)\b/i },
  { category: "Work", re: /\b(meeting|deadline|project|client|report|standup|sprint)\b/i },
  { category: "Education", re: /\b(assignment|exam|class|homework|lecture|syllabus)\b/i },
];

function classifyRuleBased(text) {
  for (const { category, re } of CATEGORY_RULES) {
    if (re.test(text)) return category;
  }
  return "Personal";
}

export async function classifyMessage(text) {
  if (!text?.trim()) return { category: "Personal", confidence: 0.3 };

  const ruleCategory = classifyRuleBased(text);

  const aiText = await complete({
    system: 'Classify this chat message into exactly one category: Personal, Work, Finance, OTP, Shopping, Education. Respond with ONLY the category word.',
    prompt: text,
    maxTokens: 10,
  });
  const validCategories = ["Personal", "Work", "Finance", "OTP", "Shopping", "Education"];
  const aiCategory = validCategories.find((c) => aiText?.trim().toLowerCase().includes(c.toLowerCase()));

  return { category: aiCategory || ruleCategory, confidence: aiCategory ? 0.9 : 0.6 };
}
