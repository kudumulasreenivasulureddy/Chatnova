import { complete } from "../aiProvider.js";

const EVENT_PATTERNS = [
  /\b(meeting|call|appointment|event|party|dinner|lunch)\b.{0,40}\b(tomorrow|today|mon|tue|wed|thu|fri|sat|sun|\d{1,2}(am|pm))\b/i,
];

function guessDateTime(text) {
  const lower = text.toLowerCase();
  const now = new Date();
  let date = new Date(now);
  if (lower.includes("tomorrow")) date.setDate(date.getDate() + 1);

  const timeMatch = lower.match(/\b(\d{1,2})\s?(am|pm)\b/);
  let startTime = "09:00";
  if (timeMatch) {
    let h = parseInt(timeMatch[1], 10);
    if (timeMatch[2] === "pm" && h < 12) h += 12;
    startTime = `${String(h).padStart(2, "0")}:00`;
  }
  return { date: date.toISOString().slice(0, 10), startTime };
}

// Detects a calendar-event candidate from a message — DRAFT only. The route layer
// wraps this in confirmationService.proposeAction; nothing is created until the user
// confirms (spec section 4: "Never create events silently").
export async function detectEventFromMessage(text) {
  if (!EVENT_PATTERNS.some((re) => re.test(text))) return null;

  let title = text.slice(0, 80);
  const { date, startTime } = guessDateTime(text);
  let finalDate = date, finalTime = startTime;

  const aiText = await complete({
    system: 'Extract a calendar event from this message as JSON only: {"title": "short title", "date": "YYYY-MM-DD or null", "startTime": "HH:MM or null"}. JSON only.',
    prompt: text, maxTokens: 100,
  });
  if (aiText) {
    try {
      const parsed = JSON.parse(aiText);
      if (parsed.title) title = parsed.title;
      if (parsed.date) finalDate = parsed.date;
      if (parsed.startTime) finalTime = parsed.startTime;
    } catch { /* keep rule-based values */ }
  }

  return { title, date: finalDate, startTime: finalTime };
}
