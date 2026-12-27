import { db, uuid } from "../../../db.js";
import { complete } from "../aiProvider.js";

export async function createNote(userId, { title, content, tags = [], sourceMessageIds = [] }) {
  if (!content?.trim()) throw new Error("Note content is required");
  await db.read();
  const note = {
    id: uuid(), userId, title: (title || "Untitled note").slice(0, 150),
    content: content.slice(0, 5000), tags: tags.slice(0, 10),
    sourceMessageIds, createdAt: Date.now(), updatedAt: Date.now(),
  };
  db.data.notes.push(note);
  await db.write();
  return note;
}

// Builds note content from selected messages, with an optional AI summarization pass —
// still just a DRAFT returned to the caller; saving goes through createNote() only
// after the user reviews it (wrapped in confirmationService by the route layer).
export async function draftNoteFromMessages(userId, chatId, messageIds, summarize) {
  await db.read();
  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!chat || !chat.members.includes(userId)) throw new Error("Chat not found");

  const messages = db.data.messages.filter((m) => messageIds.includes(m.id) && m.chatId === chatId).sort((a, b) => a.time - b.time);
  if (messages.length === 0) throw new Error("No messages found");

  const rawText = messages.map((m) => {
    const sender = db.data.users.find((u) => u.id === m.from)?.name || "Unknown";
    return `${sender}: ${m.kind === "text" ? m.text : `[${m.kind}]`}`;
  }).join("\n");

  if (!summarize) return { title: "Chat excerpt", content: rawText };

  const aiText = await complete({
    system: "Summarize this chat excerpt into concise note content, 3-6 sentences or bullet points.",
    prompt: rawText, maxTokens: 300,
  });

  return { title: "Chat summary", content: aiText || rawText };
}

export async function listNotes(userId, { q } = {}) {
  await db.read();
  let items = db.data.notes.filter((n) => n.userId === userId);
  if (q) {
    const lower = q.toLowerCase();
    items = items.filter((n) => n.title.toLowerCase().includes(lower) || n.content.toLowerCase().includes(lower) || n.tags.some((t) => t.toLowerCase().includes(lower)));
  }
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function editNote(userId, noteId, updates) {
  await db.read();
  const note = db.data.notes.find((n) => n.id === noteId && n.userId === userId);
  if (!note) throw new Error("Note not found");
  if (updates.title !== undefined) note.title = updates.title.slice(0, 150);
  if (updates.content !== undefined) note.content = updates.content.slice(0, 5000);
  if (updates.tags !== undefined) note.tags = updates.tags.slice(0, 10);
  note.updatedAt = Date.now();
  await db.write();
  return note;
}

export async function deleteNote(userId, noteId) {
  await db.read();
  const before = db.data.notes.length;
  db.data.notes = db.data.notes.filter((n) => !(n.id === noteId && n.userId === userId));
  await db.write();
  return db.data.notes.length < before;
}
