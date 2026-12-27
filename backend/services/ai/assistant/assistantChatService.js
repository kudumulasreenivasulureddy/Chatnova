import { db, uuid } from "../../../db.js";
import { complete } from "../aiProvider.js";
import { checkAndRecordUsage, validatePromptLength, withRetry } from "./usageService.js";
import { proposeAction } from "./confirmationService.js";
import { detectTaskFromMessage } from "./taskService.js";
import { detectEventFromMessage } from "./calendarDetectionService.js";
import { naturalLanguageSearch } from "../searchService.js";
import { translateText } from "../translationService.js";
import { generateReplies } from "../replyService.js";
import { summarizeChat } from "../summaryService.js";

/**
 * The single entry point for the dedicated AI Assistant screen (spec section 1/2).
 * Read-only requests (answer, summarize, search, translate) execute and return a reply
 * immediately. Anything that would create/send/delete something instead returns
 * `needsConfirmation: true` with a pending action id from confirmationService — the
 * frontend must show a confirm screen before anything happens.
 */

function getOrCreateConversation(userId) {
  db.data.aiConversations ||= [];
  let convo = db.data.aiConversations.find((c) => c.userId === userId);
  if (!convo) {
    convo = { id: uuid(), userId, messages: [], createdAt: Date.now(), updatedAt: Date.now() };
    db.data.aiConversations.push(convo);
  }
  return convo;
}

export async function getConversation(userId) {
  await db.read();
  return getOrCreateConversation(userId);
}

export async function clearConversation(userId) {
  await db.read();
  const convo = getOrCreateConversation(userId);
  convo.messages = [];
  convo.updatedAt = Date.now();
  await db.write();
  return convo;
}

const INTENTS = [
  { key: "create_reminder", re: /^(remind me|create a reminder|set a reminder)\b/i },
  { key: "create_task", re: /^(create a task|add a task|task:)\b/i },
  { key: "create_event", re: /^(schedule|create an event|add an event)\b/i },
  { key: "translate", re: /^translate\b/i },
  { key: "summarize", re: /^summarize\b/i },
  { key: "search", re: /^(find|search|show)\b/i },
  { key: "reply_draft", re: /^(draft|write|suggest)\b.{0,20}\breply\b/i },
];

function classifyIntent(text) {
  for (const { key, re } of INTENTS) if (re.test(text)) return key;
  return "general";
}

export async function processMessage(io, userId, text, { chatId } = {}) {
  validatePromptLength(text);
  await checkAndRecordUsage(userId, Math.ceil(text.length / 4));

  await db.read();
  const convo = getOrCreateConversation(userId);
  convo.messages.push({ role: "user", text, createdAt: Date.now() });

  const intent = classifyIntent(text);
  let reply, needsConfirmation = false, pendingAction = null;

  switch (intent) {
    case "create_reminder": {
      const title = text.replace(/^(remind me( to)?|create a reminder( to)?|set a reminder( to)?)\s*/i, "");
      const suggestedDate = Date.now() + 86400000;
      pendingAction = await proposeAction(userId, "create_reminder", { title, date: suggestedDate, type: "general" }, `Remind you: "${title}"`);
      needsConfirmation = true;
      reply = `I'll set a reminder: "${title}". Please confirm.`;
      break;
    }
    case "create_task": {
      const detected = (await detectTaskFromMessage(text)) || { title: text.replace(/^(create a task|add a task|task:)\s*/i, ""), due: null };
      pendingAction = await proposeAction(userId, "create_task", { title: detected.title, due: detected.due }, `Create task: "${detected.title}"`);
      needsConfirmation = true;
      reply = `I'll create a task: "${detected.title}". Please confirm.`;
      break;
    }
    case "create_event": {
      const detected = (await detectEventFromMessage(text)) || { title: text, date: new Date(Date.now() + 86400000).toISOString().slice(0, 10), startTime: "09:00" };
      pendingAction = await proposeAction(userId, "create_event", detected, `Create event: "${detected.title}" on ${detected.date}`);
      needsConfirmation = true;
      reply = `I'll create an event: "${detected.title}" on ${detected.date}. Please confirm.`;
      break;
    }
    case "translate": {
      const match = text.match(/translate\s+(.+?)\s+(?:into|to)\s+(\w+)/i);
      if (match) {
        const result = await translateText(match[1], match[2]);
        reply = result.translated;
      } else {
        reply = "Tell me what to translate and which language, e.g. \"translate hello into Telugu\".";
      }
      break;
    }
    case "summarize": {
      if (chatId) {
        const result = await summarizeChat(chatId, userId, "all");
        reply = result.summary;
      } else {
        reply = "Open a chat first, or tell me which chat to summarize.";
      }
      break;
    }
    case "search": {
      const query = text.replace(/^(find|search|show)\s*/i, "");
      const result = await naturalLanguageSearch(query, userId);
      reply = result.results.length > 0
        ? `Found ${result.results.length} result(s). Top match: "${result.results[0].text || result.results[0].kind}" from ${result.results[0].senderName}.`
        : "No results found.";
      break;
    }
    case "reply_draft": {
      if (chatId) {
        const result = await generateReplies(chatId, userId, "smart");
        reply = `Suggested reply: "${result.suggestion}"`;
      } else {
        reply = "Open a chat first so I know what to reply to.";
      }
      break;
    }
    default: {
      reply = await withRetry(() => complete({
        system: "You are a helpful personal assistant inside a chat app. Be concise. You can also: create reminders/tasks/events (ask the user to phrase it as a command), translate, summarize chats, search, and draft replies.",
        prompt: text, maxTokens: 300,
      }));
      if (!reply) reply = "I can help with reminders, tasks, events, translation, summaries, search, and reply drafts — try phrasing your request as a command, or add an AI API key in backend/.env for open-ended answers.";
    }
  }

  convo.messages.push({ role: "assistant", text: reply, createdAt: Date.now() });
  convo.updatedAt = Date.now();
  await db.write();

  return { reply, needsConfirmation, pendingAction };
}
