import { db, uuid } from "../../../db.js";
import { complete } from "../aiProvider.js";

const TASK_PATTERNS = [
  { re: /\b(finish|complete|submit|send|prepare|review|deliver)\b.{0,60}\b(by|before|due)\b\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|\d{1,2}\/\d{1,2})/i },
  { re: /\btodo\b|\bto-do\b|\baction item\b/i },
];

function guessDue(text) {
  const lower = text.toLowerCase();
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const dayMatch = days.find((d) => lower.includes(d));
  if (dayMatch) return dayMatch.charAt(0).toUpperCase() + dayMatch.slice(1);
  if (lower.includes("tomorrow")) return "Tomorrow";
  if (lower.includes("today")) return "Today";
  return null;
}

// Detects task candidates in a message — returns a DRAFT, never saves directly (the
// caller wraps this in confirmationService.proposeAction before anything is stored).
export async function detectTaskFromMessage(text) {
  const hit = TASK_PATTERNS.some(({ re }) => re.test(text));
  if (!hit) return null;

  let title = text.slice(0, 100);
  const aiText = await complete({
    system: 'Extract a task from this message as JSON only: {"title": "short actionable title", "due": "day/date phrase or null"}. JSON only.',
    prompt: text, maxTokens: 80,
  });
  let due = guessDue(text);
  if (aiText) {
    try { const parsed = JSON.parse(aiText); if (parsed.title) title = parsed.title; if (parsed.due) due = parsed.due; }
    catch { /* keep rule-based values */ }
  }

  return { title, due };
}

export async function createTask(userId, { title, due, sourceMessageId, sourceChatId }) {
  if (!title?.trim()) throw new Error("Task title is required");
  await db.read();
  const task = {
    id: uuid(), userId, title: title.trim().slice(0, 200), due: due || null, done: false,
    sourceMessageId: sourceMessageId || null, sourceChatId: sourceChatId || null, createdAt: Date.now(),
  };
  db.data.tasks.push(task);
  await db.write();
  return task;
}

export async function listTasks(userId, { done } = {}) {
  await db.read();
  let items = db.data.tasks.filter((t) => t.userId === userId);
  if (done !== undefined) items = items.filter((t) => t.done === done);
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function toggleTask(userId, taskId) {
  await db.read();
  const task = db.data.tasks.find((t) => t.id === taskId && t.userId === userId);
  if (!task) throw new Error("Task not found");
  task.done = !task.done;
  await db.write();
  return task;
}

export async function deleteTask(userId, taskId) {
  await db.read();
  const before = db.data.tasks.length;
  db.data.tasks = db.data.tasks.filter((t) => !(t.id === taskId && t.userId === userId));
  await db.write();
  return db.data.tasks.length < before;
}
