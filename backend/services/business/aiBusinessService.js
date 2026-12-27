import { db } from "../../db.js";
import { complete } from "../ai/aiProvider.js";

// Reuses services/ai/aiProvider.js exactly as-is (same ANTHROPIC_API_KEY / OPENAI_API_KEY
// / GEMINI_API_KEY env vars, same rule-based fallback when none are set) — no new AI
// config surface for this feature, per the spec's "keep the existing provider abstraction".
//
// Privacy note: only the MINIMUM needed context is sent to the AI —
// - Reply suggestions / FAQ / classification: the message text itself, plus (for context)
//   the business's own name/category/product list. Never the customer's phone number,
//   full name is included only because it's needed for a natural-sounding reply; nothing
//   else from their user profile (privacy settings, other chats, etc.) is ever included.
// - Conversation summaries: message text only, not the customer's account data.

function ruleBasedReply(businessName) {
  return `Thanks for reaching out to ${businessName}! We'll get back to you shortly.`;
}

export async function suggestReply(businessId, customerMessage) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");

  const aiText = await complete({
    system: `You are a professional customer support assistant for "${business.name}" (${business.category || "a business"}). Write ONE helpful, polite reply to the customer's message. Output only the reply text.`,
    prompt: customerMessage,
    maxTokens: 150,
  });
  return { suggestion: aiText?.trim() || ruleBasedReply(business.name) };
}

// FAQ responses — answers using ONLY the business's own product catalog + description as
// context (never other customers' data), so this is safe to run without special gating.
export async function answerFAQ(businessId, question) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  const products = db.data.products.filter((p) => p.businessId === businessId && p.available);

  const context = [
    `Business: ${business.name} (${business.category || "general"})`,
    business.description ? `About: ${business.description}` : null,
    business.workingHours && Object.keys(business.workingHours).length ? `Hours: ${JSON.stringify(business.workingHours)}` : null,
    products.length ? `Products: ${products.map((p) => `${p.name} (₹${p.price})`).join(", ")}` : null,
  ].filter(Boolean).join("\n");

  const aiText = await complete({
    system: "Answer the customer's question using ONLY the business info provided. If you don't know, say to contact the business directly. Be concise.",
    prompt: `${context}\n\nCustomer question: ${question}`,
    maxTokens: 200,
  });

  return { answer: aiText?.trim() || `Thanks for your question! For details about ${business.name}, please message us directly and we'll help.` };
}

export async function summarizeConversation(businessId, messages) {
  if (messages.length === 0) return { summary: "No messages yet in this conversation." };
  const transcript = messages.slice(-30).map((m) => `${m.from === "customer" ? "Customer" : "Business"}: ${m.text}`).join("\n");

  const aiText = await complete({
    system: "Summarize this customer support conversation in 2-3 sentences for the business owner. Focus on what the customer needs and current status.",
    prompt: transcript,
    maxTokens: 150,
  });
  return { summary: aiText?.trim() || `${messages.length} messages exchanged. (Rule-based summary — add an AI key for a real one.)` };
}

export async function classifyBusinessMessage(text) {
  const aiText = await complete({
    system: 'Classify this customer message into exactly one: "inquiry", "complaint", "order", "support", "spam". Respond with only the category word.',
    prompt: text,
    maxTokens: 10,
  });
  const valid = ["inquiry", "complaint", "order", "support", "spam"];
  const category = valid.find((c) => aiText?.toLowerCase().includes(c));
  // Rule-based fallback
  const lower = text.toLowerCase();
  const fallback = /\b(refund|complain|bad|worst|issue)\b/.test(lower) ? "complaint"
    : /\b(order|buy|purchase)\b/.test(lower) ? "order"
    : /\b(help|support|problem)\b/.test(lower) ? "support"
    : "inquiry";
  return { category: category || fallback };
}

export async function makeProfessional(text) {
  const aiText = await complete({
    system: "Rewrite this message to sound professional and business-appropriate, keeping the same meaning. Output only the rewritten text.",
    prompt: text,
    maxTokens: 150,
  });
  return { text: aiText?.trim() || text };
}
