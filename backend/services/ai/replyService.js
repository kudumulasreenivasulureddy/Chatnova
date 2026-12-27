import { db } from "../../db.js";
import { complete } from "./aiProvider.js";

const TONE_INSTRUCTIONS = {
  smart: "Write one natural, helpful reply that fits the conversation.",
  formal: "Write one polite, professional reply suitable for a work context.",
  friendly: "Write one warm, casual reply as you'd send to a friend.",
  short: "Write one very brief reply — under 8 words.",
  long: "Write one detailed, thoughtful reply — 2-4 sentences.",
};

function nameOf(userId) {
  return db.data.users.find((u) => u.id === userId)?.name || "Someone";
}

function ruleBasedReplies(lastMessage) {
  const text = (lastMessage?.text || "").toLowerCase();
  const bank = {
    smart: "Sounds good, thanks for letting me know!",
    formal: "Thank you for the update. I will follow up shortly.",
    friendly: "Haha nice, thanks! 😊",
    short: "Got it 👍",
    long: "Thanks for sharing this — I'll take a look and get back to you with my thoughts as soon as I can.",
  };
  if (text.includes("?")) {
    bank.smart = "Good question — let me check and get back to you.";
    bank.short = "Let me check!";
  }
  if (text.includes("meeting") || text.includes("call")) {
    bank.smart = "Works for me — send the details whenever you're ready.";
  }
  return bank;
}

// Context-aware: pulls the last few messages so the AI (or fallback) replies to the
// actual thread, not just the single last message in isolation.
export async function generateReplies(chatId, userId, tone = "smart") {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");

  const messages = db.data.messages.filter((m) => m.chatId === chatId).sort((a, b) => a.time - b.time).slice(-8);
  const lastFromOther = [...messages].reverse().find((m) => m.from !== userId);

  if (messages.length === 0) return { tone, suggestion: "Say hello 👋" };

  const transcript = messages.map((m) => `${nameOf(m.from)}: ${m.kind === "text" ? m.text : `[${m.kind}]`}`).join("\n");
  const instruction = TONE_INSTRUCTIONS[tone] || TONE_INSTRUCTIONS.smart;

  const aiText = await complete({
    system: "You suggest a single reply for someone to send in a chat, written in first person as if they're typing it themselves. Output ONLY the reply text, nothing else.",
    prompt: `Conversation so far:\n${transcript}\n\n${instruction}`,
    maxTokens: 120,
  });

  const fallback = ruleBasedReplies(lastFromOther)[tone] || ruleBasedReplies(lastFromOther).smart;
  return { tone, suggestion: (aiText || fallback).trim() };
}

export async function generateAllTones(chatId, userId) {
  const tones = ["smart", "formal", "friendly", "short", "long"];
  const results = await Promise.all(tones.map((t) => generateReplies(chatId, userId, t)));
  return results.reduce((acc, r) => ({ ...acc, [r.tone]: r.suggestion }), {});
}
