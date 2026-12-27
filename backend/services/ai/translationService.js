import { db } from "../../db.js";
import { complete } from "./aiProvider.js";

// Tiny heuristic language detector for the no-API-key fallback. Real detection
// (and real translation) happens via the LLM once a key is configured — this just
// keeps the feature usable offline, not a serious substitute for fastText/franc.
const SCRIPT_PATTERNS = [
  { lang: "Telugu", re: /[\u0C00-\u0C7F]/ },
  { lang: "Hindi", re: /[\u0900-\u097F]/ },
  { lang: "Tamil", re: /[\u0B80-\u0BFF]/ },
  { lang: "Arabic", re: /[\u0600-\u06FF]/ },
  { lang: "Chinese", re: /[\u4E00-\u9FFF]/ },
  { lang: "Japanese", re: /[\u3040-\u30FF]/ },
  { lang: "Korean", re: /[\uAC00-\uD7AF]/ },
];

export function detectLanguage(text) {
  for (const { lang, re } of SCRIPT_PATTERNS) {
    if (re.test(text)) return lang;
  }
  return "English"; // default assumption for Latin script in this demo
}

// TODO(you): the fallback below is intentionally minimal (a tiny phrase dictionary)
// so translation "works" with zero setup — for real quality, set an AI API key
// (see aiProvider.js) and every call here automatically upgrades.
const MINI_DICTIONARY = {
  "how are you": { Telugu: "మీరు ఎలా ఉన్నారు", Hindi: "आप कैसे हैं", Spanish: "¿Cómo estás?" },
  "thank you": { Telugu: "ధన్యవాదాలు", Hindi: "धन्यवाद", Spanish: "Gracias" },
  "good morning": { Telugu: "శుభోదయం", Hindi: "सुप्रभात", Spanish: "Buenos días" },
};

function ruleBasedTranslate(text, targetLang) {
  const lower = text.toLowerCase().trim();
  const hit = MINI_DICTIONARY[lower];
  if (hit?.[targetLang]) return hit[targetLang];
  return `[${targetLang} translation unavailable offline] ${text}`;
}

export async function translateText(text, targetLang) {
  if (!text?.trim()) throw new Error("text is required");
  const detected = detectLanguage(text);

  const aiText = await complete({
    system: `Translate the user's message into ${targetLang}. Output ONLY the translated text, no explanation.`,
    prompt: text,
    maxTokens: 300,
  });

  return {
    original: text,
    detectedLanguage: detected,
    targetLang,
    translated: aiText?.trim() || ruleBasedTranslate(text, targetLang),
  };
}

export async function translateChat(chatId, userId, targetLang) {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");

  const messages = db.data.messages
    .filter((m) => m.chatId === chatId && m.kind === "text")
    .sort((a, b) => a.time - b.time)
    .slice(-30);

  const translated = await Promise.all(
    messages.map(async (m) => ({ id: m.id, ...(await translateText(m.text, targetLang)) }))
  );
  return translated;
}

// Voice transcripts (from the Voice Assistant / voice notes) go through the same
// translateText() path — kept as a distinct export so callers/UI can label it clearly
// and so it's easy to add transcript-specific cleanup (filler word removal, etc.) later.
export async function translateVoiceTranscript(transcript, targetLang) {
  return translateText(transcript, targetLang);
}
