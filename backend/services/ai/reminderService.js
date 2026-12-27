import { db, uuid } from "../../db.js";
import { complete } from "./aiProvider.js";

// Rule-based detector — regex/keyword patterns for the exact categories in the spec.
// This runs regardless of AI key presence (fast + free); the LLM pass (when configured)
// is used to additionally extract a cleaner date/time, but detection itself never
// depends on having a key, so this feature is fully usable offline.
const PATTERNS = [
  { type: "meeting", re: /\b(meeting|call)\b.{0,30}\b(tomorrow|today|mon|tue|wed|thu|fri|sat|sun|\d{1,2}(am|pm))\b/i },
  { type: "birthday", re: /\bbirthday\b/i },
  { type: "payment", re: /\b(pay|payment|due|bill|invoice)\b.{0,20}\b(tomorrow|today|by|before|due)\b/i },
  { type: "interview", re: /\binterview\b/i },
  { type: "assignment", re: /\b(assignment|submission|deadline|submit)\b/i },
];

function guessDate(text) {
  const lower = text.toLowerCase();
  const now = new Date();
  if (lower.includes("tomorrow")) {
    const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
    return d.getTime();
  }
  if (lower.includes("today")) {
    const d = new Date(now); d.setHours(18, 0, 0, 0);
    return d.getTime();
  }
  const timeMatch = lower.match(/\b(\d{1,2})\s?(am|pm)\b/);
  if (timeMatch) {
    const d = new Date(now);
    let h = parseInt(timeMatch[1], 10);
    if (timeMatch[2] === "pm" && h < 12) h += 12;
    d.setHours(h, 0, 0, 0);
    if (d.getTime() < now.getTime()) d.setDate(d.getDate() + 1); // if time already passed today, assume tomorrow
    return d.getTime();
  }
  // Default: no confident date found -> suggest "in 1 day" so it's still actionable
  const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
  return d.getTime();
}

function detectRuleBased(text) {
  for (const { type, re } of PATTERNS) {
    if (re.test(text)) {
      return { type, confidence: 0.7, suggestedDate: guessDate(text) };
    }
  }
  return null;
}

// Scans a chat's recent messages for reminder-worthy content. Returns *candidates* —
// nothing is written to the DB until the user confirms (see confirmReminder below),
// matching the spec's "after user confirmation" requirement.
export async function detectReminders(chatId, userId) {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");

  const messages = db.data.messages
    .filter((m) => m.chatId === chatId && m.kind === "text")
    .sort((a, b) => b.time - a.time)
    .slice(0, 40);

  const candidates = [];
  for (const m of messages) {
    const hit = detectRuleBased(m.text);
    if (!hit) continue;

    let suggestedDate = hit.suggestedDate;
    let title = m.text.slice(0, 80);

    // If an AI key is configured, ask it to extract a cleaner title + confirm/refine the date.
    const aiText = await complete({
      system: 'Extract a reminder from this message as JSON only: {"title": "short title", "isoDate": "YYYY-MM-DDTHH:mm:ss or null"}. JSON only, no explanation.',
      prompt: m.text,
      maxTokens: 100,
    });
    if (aiText) {
      try {
        const parsed = JSON.parse(aiText);
        if (parsed.title) title = parsed.title;
        if (parsed.isoDate) { const d = new Date(parsed.isoDate); if (!isNaN(d)) suggestedDate = d.getTime(); }
      } catch { /* keep rule-based values */ }
    }

    candidates.push({
      messageId: m.id, chatId, type: hit.type, title,
      suggestedDate, sourceText: m.text, confidence: hit.confidence,
    });
  }

  return candidates;
}

export async function createReminder(userId, { chatId, messageId, type, title, date }) {
  await db.read();
  const reminder = {
    id: uuid(), userId, chatId, messageId, type, title,
    date, status: "confirmed", createdAt: Date.now(),
  };
  db.data.reminders.push(reminder);
  await db.write();
  return reminder;
}

export async function listReminders(userId) {
  await db.read();
  return db.data.reminders
    .filter((r) => r.userId === userId)
    .sort((a, b) => a.date - b.date);
}

export async function dismissReminder(userId, reminderId) {
  await db.read();
  const before = db.data.reminders.length;
  db.data.reminders = db.data.reminders.filter((r) => !(r.id === reminderId && r.userId === userId));
  await db.write();
  return db.data.reminders.length < before;
}
