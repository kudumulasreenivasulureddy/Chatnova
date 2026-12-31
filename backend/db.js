import { v4 as uuid } from "uuid";
import {
  createDatabaseEngine,
  onDbChange,
  getDbEngineInfo,
  getCollectionStats,
  getChangeFeed,
  getLatestChangeSeq,
  queryIndexedCollection,
  createDbSnapshot,
  listDbSnapshots,
  checkpointWal,
  REALTIME_COLLECTIONS,
} from "./db/databaseEngine.js";

// Lightweight in-process mutex to prevent concurrent read/write races
// when multiple devices hit the real-time server simultaneously.
let lockChain = Promise.resolve();
export function withDbLock(fn) {
  const run = lockChain.then(fn, fn);
  lockChain = run.then(() => {}, () => {});
  return run;
}

const defaultData = {
  users: [],
  chats: [],
  messages: [],
  otps: {},
  emailOtps: {},
  contacts: [],
  otpAttempts: {},
  sessions: [],
  scheduled: [],
  calls: [],
  reminders: [],
  callSummaries: [],
  blocks: [],
  reports: [],
  loginHistory: [],
  secretChatKeys: [],
  communities: [],
  channels: [],
  channelPosts: [],
  channelComments: [],
  businesses: [],
  products: [],
  customers: [],
  conversations: [],
  events: [],
  notifications: [],
  transactions: [],
  paymentRequests: [],
  splitBills: [],
  refunds: [],
  webhookEvents: [],
  aiConversations: [],
  aiPendingActions: [],
  aiMemory: [],
  aiAuditLog: [],
  aiUsage: [],
  aiCallSummaries: [],
  tasks: [],
  notes: [],
  developerAccounts: [],
  apps: [],
  apiKeys: [],
  apiUsage: [],
  devWebhooks: [],
  devWebhookDeliveries: [],
  adminAuditLog: [],
  securityEvents: [],
  arvrSessions: [],
  statuses: [],
};

// Backwards-compatible `db` facade used by all existing V1-V8 routes and services.
// Backed by the ACID SQLite WAL + CDC real-time database engine in db/databaseEngine.js.
let engine = null;
let writeChain = Promise.resolve();

export const db = {
  data: structuredClone(defaultData),
  async read() {
    if (!engine) return db.data;
    await writeChain;
    db.data = await engine.read();
    return db.data;
  },
  async write() {
    if (!engine) return;
    // Take a synchronous deep snapshot BEFORE queuing so subsequent in-memory
    // mutations or reads from concurrent requests cannot corrupt or wipe this write.
    const snapshot = structuredClone(db.data);
    const next = writeChain.then(
      () => engine.write(snapshot),
      () => engine.write(snapshot)
    );
    writeChain = next.then(() => {}, () => {});
    return next;
  },
  async mutate(fn) {
    return withDbLock(async () => {
      await db.read();
      const result = await fn(db.data);
      await db.write();
      return result;
    });
  },
};

export async function initDB() {
  engine = await createDatabaseEngine(defaultData);
  await db.read();
  db.data ||= structuredClone(defaultData);

  // Ensure every collection exists (fresh DB or migrated from older db.json)
  for (const [k, v] of Object.entries(defaultData)) {
    if (db.data[k] === undefined || db.data[k] === null) {
      db.data[k] = structuredClone(v);
    }
  }

  db.data.users.forEach((u) => {
    u.adminRole ||= null;
    u.twoFactor ||= { enabled: false, secret: null, backupCodesHashed: [], verifiedAt: null, pendingSecret: null };
    u.twoFactor.pendingSecret ??= null;
    u.accountStatus ||= "active";
    u.lastSeen ??= null;
    u.aiPreferences ||= {
      memoryEnabled: false,
      contextAccess: {
        currentChat: true, selectedChats: [], files: false,
        calendar: false, tasks: false, notes: false,
      },
      dailySummaryEnabled: false,
      notificationsEnabled: true,
    };
  });

  if (process.env.BOOTSTRAP_ADMIN_USER_ID) {
    const bootstrap = db.data.users.find((u) => u.id === process.env.BOOTSTRAP_ADMIN_USER_ID);
    if (bootstrap && !bootstrap.adminRole) bootstrap.adminRole = "super_admin";
  }

  const shouldSeedDemo = String(process.env.SEED_DEMO_DATA || "true").toLowerCase() !== "false";
  if (db.data.users.length === 0 && shouldSeedDemo) {
    const me = { id: "u_me", phone: "9876543210", name: "You", avatarColor: "#25D366", status: "" };
    const ananya = { id: "u_ananya", phone: "9000000001", name: "Ananya Rao", avatarColor: "#D9A441", status: "Busy" };
    const karthik = { id: "u_karthik", phone: "9000000002", name: "Karthik", avatarColor: "#7C6FE0", status: "" };
    const meera = { id: "u_meera", phone: "9000000003", name: "Meera", avatarColor: "#E0708A", status: "" };
    db.data.users.push(me, ananya, karthik, meera);

    const chat1 = { id: uuid(), type: "personal", members: [me.id, ananya.id], createdAt: Date.now() };
    const chat2 = { id: uuid(), type: "personal", members: [me.id, karthik.id], createdAt: Date.now() };
    const group1 = { id: uuid(), type: "group", name: "Team Launch 🚀", members: [me.id, ananya.id, karthik.id, meera.id], createdAt: Date.now() };
    db.data.chats.push(chat1, chat2, group1);

    db.data.messages.push(
      { id: uuid(), chatId: chat1.id, from: ananya.id, text: "Did you finish the repo review?", time: Date.now() - 1000 * 60 * 40, status: "seen", seenBy: [me.id] },
      { id: uuid(), chatId: chat1.id, from: me.id, text: "Almost done, sending in 10 mins", time: Date.now() - 1000 * 60 * 35, status: "delivered", seenBy: [] },
      { id: uuid(), chatId: chat2.id, from: karthik.id, text: "Call me when free", time: Date.now() - 1000 * 60 * 60 * 20, status: "sent", seenBy: [] },
      { id: uuid(), chatId: group1.id, from: ananya.id, text: "Deck's ready, check the shared folder", time: Date.now() - 1000 * 60 * 90, status: "sent", seenBy: [] }
    );
  }

  db.data.chats.forEach((c) => {
    c.hiddenBy ||= [];
    c.isSecret ??= false;
    c.disappearing ||= { enabled: false, durationMs: null };
  });
  db.data.users.forEach((u) => {
    u.privacySettings ||= {
      lastSeen: "everyone", onlineStatus: "everyone", profilePhoto: "everyone", about: "everyone",
      readReceipts: "everyone", typingIndicator: "everyone",
      whoCanAddToGroups: "everyone", whoCanCall: "everyone", whoCanMessage: "everyone",
    };
    u.appLock ||= { enabled: false, pinHash: null, pinSalt: null, autoLockMinutes: 1 };
    u.webauthnCredentials ||= [];
  });

  await db.write();
  console.log(`[database] Ready — engine=${engine.mode} file=${engine.filePath}`);
}

export {
  uuid,
  onDbChange,
  getDbEngineInfo,
  getCollectionStats,
  getChangeFeed,
  getLatestChangeSeq,
  queryIndexedCollection,
  createDbSnapshot,
  listDbSnapshots,
  checkpointWal,
  REALTIME_COLLECTIONS,
};
