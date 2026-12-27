import { db } from "../../db.js";
import { complete } from "./aiProvider.js";

function labelFor(chat, userId) {
  if (chat.type === "group") return chat.name;
  const otherId = chat.members.find((m) => m !== userId);
  return db.data.users.find((u) => u.id === otherId)?.name || "Unknown";
}

function nameOf(userId) {
  return db.data.users.find((u) => u.id === userId)?.name || "Someone";
}

function formatTranscript(messages, limit = 60) {
  return messages
    .slice(-limit)
    .map((m) => `${nameOf(m.from)}: ${m.kind === "text" ? m.text : `[${m.kind}]`}`)
    .join("\n");
}

// Rule-based fallback: no LLM configured -> produce a useful, honest summary from
// simple heuristics (message counts, senders, longest/most recent messages) rather
// than pretending to "understand" the conversation.
function ruleBasedSummary(messages, label) {
  if (messages.length === 0) return `No messages yet in ${label}.`;
  const senders = {};
  messages.forEach((m) => { senders[m.from] = (senders[m.from] || 0) + 1; });
  const topSender = Object.entries(senders).sort((a, b) => b[1] - a[1])[0];
  const last = messages[messages.length - 1];
  const mediaCount = messages.filter((m) => m.kind !== "text").length;

  return [
    `${messages.length} messages in ${label}.`,
    `Most active: ${nameOf(topSender[0])} (${topSender[1]} messages).`,
    mediaCount ? `${mediaCount} media/file message(s) shared.` : null,
    `Most recent: "${last.kind === "text" ? last.text : `[${last.kind}]`}" from ${nameOf(last.from)}.`,
    `(Rule-based summary — add an AI API key in backend/.env for a real natural-language summary.)`,
  ].filter(Boolean).join(" ");
}

async function summarizeMessages(messages, label) {
  if (messages.length === 0) return `No messages yet in ${label}.`;

  const aiText = await complete({
    system: "You summarize chat conversations concisely for a busy person. 2-4 sentences, plain language, no preamble.",
    prompt: `Summarize this conversation from "${label}":\n\n${formatTranscript(messages)}`,
    maxTokens: 200,
  });

  return aiText || ruleBasedSummary(messages, label);
}

export async function summarizeChat(chatId, userId, scope = "all") {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");

  let messages = db.data.messages.filter((m) => m.chatId === chatId).sort((a, b) => a.time - b.time);
  const label = labelFor(chat, userId);

  if (scope === "unread") {
    messages = messages.filter((m) => m.from !== userId && !m.seenBy?.includes(userId));
  }

  const summary = await summarizeMessages(messages, label);
  return { chatId, label, scope, messageCount: messages.length, summary };
}

async function summarizePeriod(userId, sinceMs, label) {
  await db.read();
  const myChats = db.data.chats.filter((c) => c.members.includes(userId));
  const perChat = [];

  for (const chat of myChats) {
    const messages = db.data.messages.filter((m) => m.chatId === chat.id && m.time >= sinceMs);
    if (messages.length === 0) continue;
    perChat.push({ chatId: chat.id, label: labelFor(chat, userId), messageCount: messages.length });
  }

  if (perChat.length === 0) return { label, chats: [], summary: `No new activity in your ${label.toLowerCase()}.` };

  const aiText = await complete({
    system: "You write a brief daily/weekly digest of someone's chat activity. Be concise, group by conversation, 3-6 sentences max.",
    prompt: `Summarize this period's chat activity:\n${perChat.map((c) => `- ${c.label}: ${c.messageCount} messages`).join("\n")}`,
    maxTokens: 250,
  });

  const fallback = `Across ${perChat.length} conversation(s): ` +
    perChat.map((c) => `${c.label} (${c.messageCount})`).join(", ") + ".";

  return { label, chats: perChat, summary: aiText || fallback };
}

export function dailySummary(userId) {
  return summarizePeriod(userId, Date.now() - 24 * 60 * 60 * 1000, "Daily digest");
}

export function weeklySummary(userId) {
  return summarizePeriod(userId, Date.now() - 7 * 24 * 60 * 60 * 1000, "Weekly digest");
}
