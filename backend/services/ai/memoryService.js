import { db } from "../../db.js";
import { complete } from "./aiProvider.js";
import { naturalLanguageSearch } from "./searchService.js";

function nameOf(userId) {
  return db.data.users.find((u) => u.id === userId)?.name || "Unknown";
}

// "AI Memory" is really: (1) find the relevant messages via search, then
// (2) answer the question using them as context. It deliberately reuses
// searchService rather than re-implementing retrieval — one retrieval path
// for the whole AI module, easier to improve in one place later (e.g. swap
// in real embeddings/vector search without touching this file's logic).
export async function answerFromMemory(question, userId) {
  await db.read();

  const { results } = await naturalLanguageSearch(question, userId);
  const relevant = results.slice(0, 15);

  if (relevant.length === 0) {
    return { question, answer: "I couldn't find anything in your chats related to that.", sources: [] };
  }

  const context = relevant
    .map((m) => `[${new Date(m.time).toLocaleDateString()}] ${nameOf(m.from)} (${m.chatLabel}): ${m.kind === "text" ? m.text : `[${m.kind}]`}`)
    .join("\n");

  const aiText = await complete({
    system: "Answer the user's question using ONLY the provided chat excerpts. If the answer isn't in them, say you're not sure. Be concise — 1-3 sentences.",
    prompt: `Chat excerpts:\n${context}\n\nQuestion: ${question}`,
    maxTokens: 200,
  });

  const fallback = relevant[0]
    ? `Closest match: "${relevant[0].text || `[${relevant[0].kind}]`}" from ${relevant[0].senderName} on ${new Date(relevant[0].time).toLocaleDateString()}. (Rule-based match — add an AI key for a direct natural-language answer.)`
    : "I couldn't find anything relevant.";

  return {
    question,
    answer: aiText?.trim() || fallback,
    sources: relevant.map((m) => ({ chatId: m.chatId, messageId: m.id, chatLabel: m.chatLabel, time: m.time })),
  };
}
