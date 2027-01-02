import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { verifyAccessToken } from "../services/sessionService.js";
import { roleHasPermission } from "../services/admin/adminAuthService.js";
import {
  db,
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
} from "../db.js";
import { getLanUrls, getRealtimeStats } from "../realtime/realtimeServer.js";
import { getHttpMetrics } from "../realtime/requestMetrics.js";

const router = Router();

function stripPrivateUserFields(u) {
  if (!u || typeof u !== "object") return u;
  const { appLock, twoFactor, webauthnCredentials, passwordHash, passwordSalt, email, phone, ...safe } = u;
  return safe;
}

// POST /api/realtime/db/backup — restricted to platform admins in production
async function requireOpsOrDev(req, res, next) {
  if (process.env.NODE_ENV !== "production") return next();
  await db.read();
  const user = db.data.users.find((u) => u.id === req.userId);
  const phones = (process.env.ADMIN_PHONE_NUMBERS || "").split(",").map((p) => p.trim()).filter(Boolean);
  if (user && (roleHasPermission(user.adminRole, "health.view") || user.adminRole === "super_admin" || (user.phone && phones.includes(user.phone)))) {
    return next();
  }
  return res.status(403).json({ error: "Admin access required in production" });
}

// Authorization helper so CDC feeds / SSE streams / collection queries never leak
// private messages, notifications, tasks, notes, or another user's private records.
export function canUserAccessRecord(userId, event, context) {
  const { collection, ownerId, chatId, data } = event;
  if (!collection) return false;

  // Global / public catalog collections
  if (["statuses", "communities", "channels", "channelPosts", "businesses", "products"].includes(collection)) {
    return true;
  }
  if (collection === "users") {
    return true; // already sanitized (no PIN/2FA/WebAuthn fields)
  }
  if (collection === "chats") {
    if (event.op === "delete") return true;
    return Array.isArray(data?.members) && data.members.includes(userId);
  }
  if (collection === "messages") {
    return chatId ? context.chatIds.has(chatId) : false;
  }
  if (collection === "calls") {
    return Array.isArray(data?.participants) ? data.participants.includes(userId) : (ownerId === userId);
  }
  if (collection === "transactions") {
    return data?.senderId === userId || data?.receiverId === userId || ownerId === userId;
  }
  if (collection === "events") {
    return data?.creatorId === userId || (Array.isArray(data?.inviteeUserIds) && data.inviteeUserIds.includes(userId));
  }
  // Strictly private collections: notifications, tasks, notes, contacts
  return ownerId === userId || data?.userId === userId || data?.ownerId === userId;
}

async function getUserContext(userId) {
  await db.read();
  const chatIds = new Set(
    db.data.chats.filter((c) => Array.isArray(c.members) && c.members.includes(userId)).map((c) => c.id)
  );
  return { chatIds };
}

function sseAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : req.query.token;
  if (!token) return res.status(401).json({ error: "Missing token" });
  try {
    const payload = verifyAccessToken(String(token));
    req.userId = payload.userId;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

// GET /api/realtime/db/stream — Live Server-Sent Events (SSE) real-time database CDC stream
router.get("/db/stream", sseAuth, async (req, res) => {
  const requested = String(req.query.collections || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => REALTIME_COLLECTIONS.includes(s));
  const filterSet = requested.length > 0 ? new Set(requested) : null;
  const lastEventId = Number(req.headers["last-event-id"] || req.query.sinceSeq || 0);

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();

  const sendEvent = (eventName, data, id = null) => {
    if (id != null) res.write(`id: ${id}\n`);
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent("connected", {
    ok: true,
    latestSeq: getLatestChangeSeq(),
    collections: filterSet ? Array.from(filterSet) : REALTIME_COLLECTIONS,
    engine: getDbEngineInfo().engine,
    serverTime: Date.now(),
  });

  // Replay missed events if client supplied Last-Event-ID / sinceSeq
  const ctx = await getUserContext(req.userId);
  if (lastEventId > 0) {
    const missed = getChangeFeed({ sinceSeq: lastEventId, limit: 100 });
    for (const evt of missed) {
      if (filterSet && !filterSet.has(evt.collection)) continue;
      if (!canUserAccessRecord(req.userId, evt, ctx)) continue;
      sendEvent("db:change", evt, evt.seq);
    }
  }

  const unsubscribe = onDbChange(async (evt) => {
    if (evt.collection === "*") return;
    if (filterSet && !filterSet.has(evt.collection)) return;
    if (evt.collection === "chats" && evt.op !== "delete" && Array.isArray(evt.data?.members)) {
      if (evt.data.members.includes(req.userId)) ctx.chatIds.add(evt.recordId);
      else ctx.chatIds.delete(evt.recordId);
    }
    if (!canUserAccessRecord(req.userId, evt, ctx)) return;
    sendEvent("db:change", evt, evt.seq);
  });

  const heartbeat = setInterval(() => {
    res.write(`: ping ${Date.now()}\n\n`);
  }, 20000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

// Everything below uses standard Bearer JWT authentication
router.use(requireAuth);

// GET /api/realtime/status — Live server + real-time database metrics
router.get("/status", (req, res) => {
  const stats = getRealtimeStats();
  const dbInfo = getDbEngineInfo();
  const port = Number(process.env.PORT || 4000);
  res.json({
    ok: true,
    serverTime: Date.now(),
    ...stats,
    myOnlineDevices: stats.devicesByUser[req.userId] || 0,
    lanUrls: getLanUrls(port),
    database: dbInfo,
  });
});

// GET /api/realtime/db/stats — Collection counts, CDC sequence, engine diagnostics
router.get("/db/stats", (req, res) => {
  res.json({
    ok: true,
    serverTime: Date.now(),
    ...getDbEngineInfo(),
    ...getCollectionStats(),
  });
});

// GET /api/realtime/db/changes?collection=&sinceSeq=&limit= — Cursor-based CDC feed
router.get("/db/changes", async (req, res) => {
  const collection = req.query.collection ? String(req.query.collection) : null;
  if (collection && !REALTIME_COLLECTIONS.includes(collection)) {
    return res.status(400).json({ error: `Unknown collection. Allowed: ${REALTIME_COLLECTIONS.join(", ")}` });
  }
  const sinceSeq = Number(req.query.sinceSeq || 0);
  const limit = Number(req.query.limit || 100);
  const ctx = await getUserContext(req.userId);

  const raw = getChangeFeed({ collection, sinceSeq, limit });
  const authorized = raw.filter((evt) => canUserAccessRecord(req.userId, evt, ctx));

  res.json({
    ok: true,
    sinceSeq,
    latestSeq: getLatestChangeSeq(),
    count: authorized.length,
    events: authorized,
  });
});

// GET /api/realtime/db/collections/:collection — Fast indexed query with pagination
router.get("/db/collections/:collection", async (req, res) => {
  const { collection } = req.params;
  if (!REALTIME_COLLECTIONS.includes(collection)) {
    return res.status(400).json({ error: `Collection not enabled for real-time queries: ${collection}` });
  }

  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const since = Number(req.query.since) || 0;
  const chatId = req.query.chatId ? String(req.query.chatId) : null;

  const ctx = await getUserContext(req.userId);
  if (chatId && !ctx.chatIds.has(chatId)) {
    return res.status(403).json({ error: "Not authorized for this chat" });
  }

  const ownerScoped = ["notifications", "tasks", "notes", "contacts"].includes(collection);
  const rows = queryIndexedCollection({
    collection,
    chatId,
    ownerId: ownerScoped ? req.userId : null,
    since,
    limit,
    offset,
  });

  if (rows === null) {
    return res.status(503).json({ error: "Indexed queries require SQLite WAL engine" });
  }

  const filtered = rows.filter((item) => {
    const evt = {
      collection,
      ownerId: item.userId || item.ownerId || item.from || item.creatorId || null,
      chatId: collection === "chats" ? item.id : (item.chatId || null),
      data: item,
      op: "select",
    };
    return canUserAccessRecord(req.userId, evt, ctx);
  });

  res.json({
    ok: true,
    collection,
    count: filtered.length,
    latestSeq: getLatestChangeSeq(),
    items: filtered.map((u) => {
      if (collection === "users") return stripPrivateUserFields(u);
      return u;
    }),
  });
});

// POST /api/realtime/db/sync — Multi-device delta sync endpoint
router.post("/db/sync", async (req, res) => {
  const sinceSeq = Number(req.body?.sinceSeq || 0);
  const limit = Math.min(Math.max(Number(req.body?.limit) || 150, 1), 250);
  const collections = Array.isArray(req.body?.collections)
    ? req.body.collections.filter((c) => REALTIME_COLLECTIONS.includes(c))
    : null;
  const colSet = collections?.length ? new Set(collections) : null;

  const ctx = await getUserContext(req.userId);
  const raw = getChangeFeed({ sinceSeq, limit });
  const events = raw.filter((e) => (!colSet || colSet.has(e.collection)) && canUserAccessRecord(req.userId, e, ctx));

  const grouped = {};
  for (const e of events) {
    grouped[e.collection] ||= [];
    grouped[e.collection].push(e);
  }

  res.json({
    ok: true,
    sinceSeq,
    latestSeq: getLatestChangeSeq(),
    serverTime: Date.now(),
    totalEvents: events.length,
    events,
    byCollection: grouped,
  });
});

// POST /api/realtime/db/backup — Atomic online SQLite WAL snapshot (VACUUM INTO)
router.post("/db/backup", requireOpsOrDev, async (req, res) => {
  try {
    const label = req.body?.label || "api";
    const snapshot = await createDbSnapshot(label);
    res.status(201).json(snapshot);
  } catch (e) {
    res.status(500).json({ error: e.message || "Snapshot backup failed" });
  }
});

// GET /api/realtime/db/backups — List available database snapshots
router.get("/db/backups", requireOpsOrDev, (req, res) => {
  res.json({ ok: true, backups: listDbSnapshots() });
});

// POST /api/realtime/db/checkpoint — Flush SQLite WAL frames into main DB file
router.post("/db/checkpoint", requireOpsOrDev, (req, res) => {
  try {
    const result = checkpointWal(req.body?.mode || "PASSIVE");
    res.status(result.ok ? 200 : 400).json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || "WAL checkpoint failed" });
  }
});

// GET /api/realtime/db/export/:collection?format=csv|json — Authorized CSV/JSON export
router.get("/db/export/:collection", async (req, res) => {
  const { collection } = req.params;
  if (!REALTIME_COLLECTIONS.includes(collection)) {
    return res.status(400).json({ error: `Collection not exportable: ${collection}` });
  }
  const ctx = await getUserContext(req.userId);
  const ownerScoped = ["notifications", "tasks", "notes", "contacts"].includes(collection);
  const rows = queryIndexedCollection({
    collection,
    ownerId: ownerScoped ? req.userId : null,
    limit: 200,
    offset: 0,
  }) || [];

  const items = rows.filter((item) => canUserAccessRecord(req.userId, {
    collection,
    ownerId: item.userId || item.ownerId || item.from || item.creatorId || null,
    chatId: collection === "chats" ? item.id : (item.chatId || null),
    data: item,
    op: "select",
  }, ctx)).map((u) => {
    if (collection === "users") return stripPrivateUserFields(u);
    const { _meta, ...clean } = u;
    return clean;
  });

  if (String(req.query.format || "csv").toLowerCase() === "json") {
    res.setHeader("Content-Disposition", `attachment; filename="chatnova-${collection}.json"`);
    return res.json({ collection, count: items.length, exportedAt: new Date().toISOString(), items });
  }

  const keys = Array.from(new Set(items.flatMap((row) => Object.keys(row || {})))).slice(0, 20);
  const esc = (v) => {
    let s = v == null ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v));
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [
    keys.map(esc).join(","),
    ...items.map((r) => keys.map((k) => esc(r[k])).join(",")),
  ].join("\r\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="chatnova-${collection}.csv"`);
  res.send(csv);
});

// GET /api/realtime/metrics — Runtime, memory, Socket.IO, and DB throughput metrics
router.get("/metrics", (req, res) => {
  const mem = process.memoryUsage();
  const rt = getRealtimeStats();
  const dbInfo = getDbEngineInfo();
  const colStats = getCollectionStats();
  res.json({
    ok: true,
    timestamp: Date.now(),
    process: {
      nodeVersion: process.version,
      pid: process.pid,
      uptimeSec: rt.uptimeSec,
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      heapTotalBytes: mem.heapTotal,
      externalBytes: mem.external,
    },
    realtime: {
      connectedSockets: rt.connectedSockets,
      onlineUsersCount: rt.onlineUsersCount,
      activeCallsCount: rt.activeCallsCount,
      transportMode: rt.transportMode,
    },
    http: getHttpMetrics(),
    database: {
      engine: dbInfo.engine,
      journalMode: dbInfo.journalMode,
      postgresConfigured: dbInfo.postgresConfigured,
      fileSizeBytes: dbInfo.fileSizeBytes,
      walSizeBytes: dbInfo.walSizeBytes,
      totalWrites: dbInfo.totalWrites,
      latestSeq: dbInfo.latestSeq,
      totalCdcEvents: colStats.totalEvents,
      lastWriteAt: dbInfo.lastWriteAt,
      counts: colStats.counts,
    },
  });
});

// GET /api/realtime/openapi.json — Self-documenting OpenAPI 3.0 spec for Chatnova real-time & DB APIs
router.get("/openapi.json", (req, res) => {
  res.json({
    openapi: "3.0.3",
    info: {
      title: "Chatnova Real-Time & Database API",
      version: "2.1.0",
      description: "Production real-time messaging, presence, WebRTC signaling, SQLite WAL / PostgreSQL CDC feeds, and multi-device sync APIs.",
    },
    servers: [{ url: "/" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      "/api/health": { get: { summary: "Public health & DB engine readiness check", security: [] } },
      "/api/presence": { get: { summary: "Currently online user IDs and lastSeen timestamps" } },
      "/api/realtime/status": { get: { summary: "Live server status, LAN URLs, online devices, and DB info" } },
      "/api/realtime/metrics": { get: { summary: "Runtime memory, Socket.IO, and DB throughput metrics" } },
      "/api/realtime/db/stats": { get: { summary: "Collection row counts, WAL/DB sizes, and CDC sequence" } },
      "/api/realtime/db/changes": {
        get: {
          summary: "Cursor-based authorized CDC change feed",
          parameters: [
            { name: "collection", in: "query", schema: { type: "string" } },
            { name: "sinceSeq", in: "query", schema: { type: "integer" } },
            { name: "limit", in: "query", schema: { type: "integer" } },
          ],
        },
      },
      "/api/realtime/db/stream": {
        get: {
          summary: "Server-Sent Events (SSE) live CDC stream with Last-Event-ID replay",
          parameters: [
            { name: "collections", in: "query", schema: { type: "string" } },
            { name: "sinceSeq", in: "query", schema: { type: "integer" } },
          ],
        },
      },
      "/api/realtime/db/collections/{collection}": {
        get: {
          summary: "Fast SQLite-indexed paginated collection query",
          parameters: [
            { name: "collection", in: "path", required: true, schema: { type: "string" } },
            { name: "chatId", in: "query", schema: { type: "string" } },
            { name: "since", in: "query", schema: { type: "integer" } },
            { name: "limit", in: "query", schema: { type: "integer" } },
            { name: "offset", in: "query", schema: { type: "integer" } },
          ],
        },
      },
      "/api/realtime/db/sync": { post: { summary: "Multi-collection batch delta sync across devices" } },
      "/api/realtime/db/backup": { post: { summary: "Create atomic online SQLite snapshot (VACUUM INTO)" } },
      "/api/realtime/db/backups": { get: { summary: "List available database snapshots" } },
      "/api/realtime/db/checkpoint": { post: { summary: "Flush SQLite WAL frames into main DB file" } },
    },
  });
});

export default router;
