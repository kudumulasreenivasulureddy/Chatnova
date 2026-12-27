import { db } from "../../db.js";
import { naturalLanguageSearch } from "./searchService.js";
import { detectReminders } from "./reminderService.js";
import { complete } from "./aiProvider.js";

function nameOf(userId) {
  return db.data.users.find((u) => u.id === userId)?.name || "Unknown";
}

// NOTE: actual speech-to-text happens in the BROWSER via the Web Speech API
// (frontend/src/App.jsx uses `webkitSpeechRecognition` — free, built into Chrome/Edge,
// no account needed). This service only handles turning the resulting TEXT transcript
// into an app action. If you want higher-accuracy STT (e.g. for non-Chrome browsers),
// TODO(you): swap in a server-side STT call here (Whisper API, Google Speech-to-Text, etc.)
// and accept an audio file instead of/alongside `transcript`.

const COMMANDS = [
  { intent: "open_chat", re: /^open (chat with |chat )?(.+)/i },
  { intent: "search", re: /^(search|find|show)\b.*/i },
  { intent: "create_reminder", re: /^(remind me|create a reminder|set a reminder)\b.*/i },
  { intent: "start_call", re: /^(call|start a (voice|video)? ?call with)\s+(.+)/i },
];

async function parseIntentRuleBased(transcript) {
  const text = transcript.trim();
  for (const { intent, re } of COMMANDS) {
    const m = text.match(re);
    if (m) return { intent, raw: text, match: m };
  }
  return { intent: "unknown", raw: text };
}

export async function executeVoiceCommand(transcript, userId) {
  if (!transcript?.trim()) throw new Error("transcript is required");
  await db.read();

  // Try the LLM for more flexible phrasing; fall back to the regex parser.
  let intentResult = null;
  const aiText = await complete({
    system: 'Classify this voice command into JSON: {"intent": "open_chat|search|create_reminder|start_call|unknown", "target": "extracted name or search query or null"}. JSON only.',
    prompt: transcript,
    maxTokens: 80,
  });
  if (aiText) {
    try { intentResult = JSON.parse(aiText); } catch { /* fall through to rule-based */ }
  }
  if (!intentResult) {
    const parsed = await parseIntentRuleBased(transcript);
    intentResult = { intent: parsed.intent, target: parsed.match?.[2] || parsed.match?.[3] || null };
  }

  switch (intentResult.intent) {
    case "open_chat": {
      const myChats = db.data.chats.filter((c) => c.members.includes(userId));
      const target = (intentResult.target || "").toLowerCase();
      const match = myChats.find((c) => {
        const label = c.type === "group" ? c.name : nameOf(c.members.find((m) => m !== userId));
        return label.toLowerCase().includes(target);
      });
      return { intent: "open_chat", success: !!match, chatId: match?.id || null, message: match ? `Opening chat` : `Couldn't find a chat matching "${intentResult.target}"` };
    }
    case "search": {
      const query = intentResult.target || transcript.replace(/^(search|find|show)\s*/i, "");
      const results = await naturalLanguageSearch(query, userId);
      return { intent: "search", success: true, ...results, message: `Found ${results.results.length} result(s)` };
    }
    case "create_reminder": {
      // Voice-created reminders aren't tied to a specific message, so we return a
      // draft for the frontend to show a confirm dialog — same "confirm before saving" flow.
      return {
        intent: "create_reminder", success: true,
        draft: { title: transcript.replace(/^(remind me( to)?|create a reminder( to)?|set a reminder( to)?)\s*/i, ""), suggestedDate: Date.now() + 24 * 60 * 60 * 1000 },
        message: "Here's a reminder draft — confirm to save it.",
      };
    }
    case "start_call": {
      const myChats = db.data.chats.filter((c) => c.members.includes(userId));
      const target = (intentResult.target || "").toLowerCase();
      const match = myChats.find((c) => {
        const label = c.type === "group" ? c.name : nameOf(c.members.find((m) => m !== userId));
        return label.toLowerCase().includes(target);
      });
      return { intent: "start_call", success: !!match, chatId: match?.id || null, callType: /video/i.test(transcript) ? "video" : "voice", message: match ? "Starting call" : `Couldn't find a contact matching "${intentResult.target}"` };
    }
    default:
      return { intent: "unknown", success: false, message: "Sorry, I didn't understand that command. Try \"open chat with Ravi\", \"search OTP messages\", \"remind me to call mom\", or \"call Ananya\"." };
  }
}
