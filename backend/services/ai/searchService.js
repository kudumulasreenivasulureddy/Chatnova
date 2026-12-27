import { db } from "../../db.js";
import { complete } from "./aiProvider.js";

function nameOf(userId) {
  return db.data.users.find((u) => u.id === userId)?.name || "Unknown";
}

// Parses a natural-language query into a structured filter WITHOUT needing an LLM —
// covers the exact examples from the spec ("Show Ravi's PDF", "Find OTP messages",
// "Show last month's photos") via keyword + entity matching. When an AI key is
// configured, the LLM is used first for broader phrasing, with this as the fallback
// (and as a fast-path for the common cases even when AI is on, since it's instant).
function parseQueryRuleBased(query, userId) {
  const q = query.toLowerCase();
  const filter = { kind: null, senderName: null, sinceMs: null, textKeywords: [] };

  // File/media kind
  if (/\bpdf\b|document|doc\b/.test(q)) filter.kind = "document";
  else if (/photo|image|picture|pic\b/.test(q)) filter.kind = "image";
  else if (/video/.test(q)) filter.kind = "video";
  else if (/voice|audio/.test(q)) filter.kind = "voice";

  // OTP / interview / other common intents -> text keyword search
  if (/\botp\b/.test(q)) filter.textKeywords.push("otp");
  if (/interview/.test(q)) filter.textKeywords.push("interview");

  // Time range: "last month", "yesterday", "this week"
  const now = Date.now();
  if (/last month/.test(q)) filter.sinceMs = now - 60 * 24 * 60 * 60 * 1000;
  else if (/this week|last week/.test(q)) filter.sinceMs = now - 7 * 24 * 60 * 60 * 1000;
  else if (/yesterday/.test(q)) filter.sinceMs = now - 2 * 24 * 60 * 60 * 1000;
  else if (/today/.test(q)) filter.sinceMs = now - 24 * 60 * 60 * 1000;

  // Sender name: match against known contacts, e.g. "Ravi's" -> "Ravi"
  const myChats = db.data.chats.filter((c) => c.members.includes(userId));
  const knownNames = new Set();
  myChats.forEach((c) => c.members.forEach((m) => { if (m !== userId) knownNames.add(nameOf(m)); }));
  for (const name of knownNames) {
    if (q.includes(name.toLowerCase().split(" ")[0])) { filter.senderName = name; break; }
  }

  return filter;
}

export async function naturalLanguageSearch(query, userId) {
  await db.read();

  // Try the LLM to extract a cleaner structured filter, but always validate/merge
  // with the rule-based parse so a bad/missing AI response never breaks search.
  let filter = parseQueryRuleBased(query, userId);

  if (process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY) {
    const aiText = await complete({
      system: 'Extract search filters as JSON only: {"kind": "image|video|document|voice|text|null", "senderName": "string|null", "textKeywords": ["..."]}. No explanation, JSON only.',
      prompt: query,
      maxTokens: 150,
    });
    try {
      const parsed = JSON.parse(aiText);
      filter = { ...filter, ...parsed, sinceMs: filter.sinceMs }; // keep our time parsing, it's more reliable than LLM guessing exact ms
    } catch { /* keep rule-based filter */ }
  }

  const myChats = db.data.chats.filter((c) => c.members.includes(userId));
  const myChatIds = new Set(myChats.map((c) => c.id));

  let results = db.data.messages.filter((m) => myChatIds.has(m.chatId));
  if (filter.kind) results = results.filter((m) => m.kind === filter.kind);
  if (filter.sinceMs) results = results.filter((m) => m.time >= filter.sinceMs);
  if (filter.senderName) {
    const senderId = db.data.users.find((u) => u.name === filter.senderName)?.id;
    if (senderId) results = results.filter((m) => m.from === senderId);
  }
  if (filter.textKeywords?.length) {
    results = results.filter((m) => filter.textKeywords.some((k) => m.text?.toLowerCase().includes(k.toLowerCase())));
  }

  results = results.sort((a, b) => b.time - a.time).slice(0, 30);

  return {
    query, filter,
    results: results.map((m) => ({
      ...m,
      chatLabel: (() => {
        const chat = myChats.find((c) => c.id === m.chatId);
        return chat?.type === "group" ? chat.name : nameOf(m.from);
      })(),
      senderName: nameOf(m.from),
    })),
  };
}
