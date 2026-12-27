import { db } from "../../db.js";

function activeUsersSince(sinceMs) {
  const activeIds = new Set();
  db.data.messages.forEach((m) => { if (m.time >= sinceMs) activeIds.add(m.from); });
  return activeIds.size;
}

// All metrics here are COUNTS/AGGREGATES only — spec section 12: "Do not expose
// private message content through analytics." No function in this file ever returns
// message text, note content, or anything else identifiable to a specific conversation.
export async function getAnalytics() {
  await db.read();
  const now = Date.now();
  const day = 86400000;

  return {
    activeUsers: {
      daily: activeUsersSince(now - day),
      weekly: activeUsersSince(now - 7 * day),
      monthly: activeUsersSince(now - 30 * day),
    },
    newRegistrations: {
      today: db.data.users.filter((u) => u.createdAt >= now - day).length,
      thisWeek: db.data.users.filter((u) => u.createdAt >= now - 7 * day).length,
    },
    totals: {
      users: db.data.users.length,
      messagesSent: db.data.messages.length,
      calls: db.data.calls.length,
      groups: db.data.chats.filter((c) => c.type === "group").length,
      communities: db.data.communities?.length || 0,
      channels: db.data.channels?.length || 0,
      businessAccounts: db.data.businesses?.length || 0,
    },
    payments: {
      totalTransactions: db.data.transactions.length,
      successful: db.data.transactions.filter((t) => t.status === "successful").length,
      totalVolume: db.data.transactions.filter((t) => t.status === "successful").reduce((sum, t) => sum + t.amount, 0),
    },
    ai: {
      requestsToday: db.data.aiUsage?.filter((u) => u.date === new Date().toISOString().slice(0, 10)).reduce((sum, u) => sum + u.requestCount, 0) || 0,
    },
    storage: {
      uploadedFilesApprox: db.data.messages.filter((m) => m.fileUrl).length,
    },
    errorRate: {
      note: "Wire this to services/observability/logger.js's error log once persisted error counts are needed — see System Health for live provider status instead.",
    },
  };
}
