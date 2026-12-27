import { db } from "../../../db.js";
import { dailySummary as chatDailySummary } from "../summaryService.js";
import { getPreferences } from "./contextPermissionService.js";

export async function generateDailySummary(userId) {
  const prefs = await getPreferences(userId);
  if (!prefs.dailySummaryEnabled) {
    throw new Error("Daily summary is disabled — enable it in AI Settings.");
  }

  await db.read();
  const since = Date.now() - 24 * 60 * 60 * 1000;

  const messagesSection = await chatDailySummary(userId); // reuses V3's per-chat digest logic, no duplication

  const tasksSection = {
    pending: db.data.tasks.filter((t) => t.userId === userId && !t.done).length,
    completedToday: db.data.tasks.filter((t) => t.userId === userId && t.done && t.createdAt >= since).length,
  };

  const eventsSection = db.data.events
    .filter((e) => (e.creatorId === userId || e.inviteeUserIds?.includes(userId)) && new Date(e.date).getTime() >= Date.now() && new Date(e.date).getTime() <= Date.now() + 3 * 86400000)
    .map((e) => ({ title: e.title, date: e.date }));

  const remindersSection = db.data.reminders
    .filter((r) => r.userId === userId && r.date >= Date.now() && r.date <= Date.now() + 86400000)
    .map((r) => ({ title: r.title, date: r.date }));

  const paymentsSection = db.data.transactions
    .filter((t) => (t.senderId === userId || t.receiverId === userId) && t.createdAt >= since && t.status === "successful")
    .map((t) => ({ amount: t.amount, type: t.senderId === userId ? "sent" : "received" }));

  const groupsSection = db.data.chats
    .filter((c) => c.type === "group" && c.members.includes(userId))
    .map((c) => ({
      name: c.name,
      recentMessages: db.data.messages.filter((m) => m.chatId === c.id && m.time >= since).length,
    }))
    .filter((g) => g.recentMessages > 0);

  return {
    generatedAt: Date.now(),
    messages: messagesSection,
    tasks: tasksSection,
    events: { upcoming: eventsSection },
    reminders: { today: remindersSection },
    payments: { recent: paymentsSection },
    groups: { active: groupsSection },
  };
}
