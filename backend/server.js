import express from "express";
import cors from "cors";
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Zero-dependency .env loader (Node 20.12+/24 built-in)
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

import { initDB, db, uuid, withDbLock, getDbEngineInfo, checkpointWal } from "./db.js";
import { requireAuth } from "./middleware/auth.js";
import { gzipCompression } from "./middleware/compression.js";
import { metricsMiddleware } from "./realtime/requestMetrics.js";
import { generalApiLimiter } from "./services/security/rateLimiter.js";
import { sweepExpiredMessages } from "./services/security/disappearingService.js";
import { sendDueReminders } from "./services/events/eventService.js";
import { sweepExpiredRequests } from "./services/payments/requestService.js";
import { logger } from "./services/observability/logger.js";
import {
  createRealtimeServer,
  emitToChatMembers,
  getLanUrls,
  getOnlineUserIds,
  isUserOnline,
  getLastSeenMap,
  getRealtimeStats,
  gracefulShutdownRealtime,
} from "./realtime/realtimeServer.js";
import realtimeApiRoutes from "./routes/realtimeApi.js";

import authRoutes from "./routes/auth.js";
import chatRoutes from "./routes/chats.js";
import aiRoutes from "./routes/ai.js";
import aiModuleRoutes from "./routes/ai/index.js";
import userRoutes from "./routes/users.js";
import uploadRoutes from "./routes/upload.js";
import deviceRoutes from "./routes/devices.js";
import backupRoutes from "./routes/backup.js";
import scheduledRoutes from "./routes/scheduled.js";
import scheduledCancelRoutes from "./routes/scheduledCancel.js";
import callRoutes from "./routes/calls.js";
import securityRoutes from "./routes/security/index.js";
import communityRoutes from "./routes/communities/index.js";
import channelRoutes from "./routes/channels/index.js";
import businessRoutes from "./routes/business/index.js";
import eventRoutes from "./routes/events.js";
import notificationRoutes from "./routes/notifications.js";
import searchRoutes from "./routes/search.js";
import paymentWebhookRoutes from "./routes/payments/webhooks.js";
import paymentRoutes from "./routes/payments/index.js";
import developerRoutes from "./routes/developer/index.js";
import publicApiRoutes from "./routes/publicapi/index.js";
import adminRoutes from "./routes/admin/index.js";
import watchRoutes from "./routes/watch.js";
import arvrRoutes from "./routes/arvr.js";
import contactsRoutes from "./routes/contacts.js";
import statusRoutes from "./routes/status.js";

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || "0.0.0.0";
const UPLOAD_DIR = path.join(__dirname, "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });

if (process.env.NODE_ENV === "production" && (!process.env.JWT_SECRET || process.env.JWT_SECRET === "dev-secret-change-me")) {
  console.warn("[SECURITY WARNING] JWT_SECRET is not set to a strong value in production! Set JWT_SECRET and JWT_REFRESH_SECRET environment variables.");
}

// Configurable CORS origins (comma-separated list) or open in dev/LAN mode
const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean)
  : "*";

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: allowedOrigins, credentials: allowedOrigins !== "*" }));
app.use(gzipCompression);

// Baseline production security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(self)");
  next();
});

// V6 CRITICAL ORDERING: payment webhooks need the RAW request body for signature
// verification — must stay mounted BEFORE express.json().
app.use("/api/payments/webhooks", paymentWebhookRoutes);

app.use(express.json({ limit: "2mb" }));
app.use(metricsMiddleware);
app.use("/api", generalApiLimiter);

// Serve uploaded files safely with anti-sniffing & forced download for non-media files
app.use("/uploads", (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!/\.(jpg|jpeg|png|gif|webp|mp4|webm|mov|mp3|ogg|wav|m4a|aac)$/i.test(req.path)) {
    res.setHeader("Content-Disposition", "attachment");
  }
  next();
}, express.static(UPLOAD_DIR));

const server = http.createServer(app);
const io = createRealtimeServer(server, { allowedOrigins });
app.set("io", io);

/* -----------------------------------------------------------------
   Real-time status & presence endpoints
----------------------------------------------------------------- */
app.get("/api/health", (req, res) => {
  const stats = getRealtimeStats();
  const dbInfo = getDbEngineInfo();
  res.json({
    ok: true,
    service: "chatnova-realtime-backend",
    version: "2.1.0",
    timestamp: Date.now(),
    uptimeSec: stats.uptimeSec,
    database: {
      engine: dbInfo.engine,
      journalMode: dbInfo.journalMode,
      latestSeq: dbInfo.latestSeq,
      postgresConfigured: dbInfo.postgresConfigured,
    },
    realtime: {
      connectedSockets: stats.connectedSockets,
      onlineUsersCount: stats.onlineUsersCount,
      activeCallsCount: stats.activeCallsCount,
      transportMode: stats.transportMode,
    },
  });
});

app.get("/api/ping", (req, res) => res.json({ ok: true, ts: Date.now() }));

app.get("/api/presence", requireAuth, (req, res) => {
  res.json({ online: getOnlineUserIds(), lastSeen: getLastSeenMap(), serverTime: Date.now() });
});

app.use("/api/realtime", realtimeApiRoutes);

/* -----------------------------------------------------------------
   Background jobs (scheduled messages, disappearing, reminders, expiry)
----------------------------------------------------------------- */
const scheduledTimer = setInterval(async () => {
  try {
    const toEmit = [];
    await withDbLock(async () => {
      await db.read();
      db.data.scheduled ||= [];
      const now = Date.now();
      const due = db.data.scheduled.filter((s) => s.sendAt <= now);
      if (due.length === 0) return;

      for (const item of due) {
        const chat = db.data.chats.find((c) => c.id === item.chatId);
        const otherOnline = chat ? chat.members.filter((m) => m !== item.from && isUserOnline(m)) : [];
        const message = {
          id: uuid(), chatId: item.chatId, from: item.from, text: item.text,
          kind: item.kind || "text", fileUrl: item.fileUrl || null, time: Date.now(),
          updatedAt: Date.now(), status: otherOnline.length > 0 ? "delivered" : "sent",
          seenBy: [], deliveredTo: otherOnline, reactions: {}, starredBy: [], mentions: [], wasScheduled: true,
        };
        db.data.messages.push(message);
        if (chat) toEmit.push({ chat, message });
      }
      db.data.scheduled = db.data.scheduled.filter((s) => s.sendAt > now);
      await db.write();
    });
    for (const { chat, message } of toEmit) emitToChatMembers(chat, "message:new", message);
  } catch (e) {
    logger.error("scheduled_publisher_failed", { error: e?.message });
  }
}, 15000);

const disappearingTimer = setInterval(async () => {
  try {
    const expired = await sweepExpiredMessages();
    if (expired.length === 0) return;
    await db.read();
    expired.forEach(({ id, chatId }) => {
      const chat = db.data.chats.find((c) => c.id === chatId);
      if (chat) emitToChatMembers(chat, "message:delete", { id, chatId });
      else io.to(chatId).emit("message:delete", { id, chatId });
    });
  } catch (e) {
    logger.error("disappearing_sweep_failed", { error: e?.message });
  }
}, 30000);

const remindersTimer = setInterval(() => {
  sendDueReminders(io).catch((e) => console.error("[event reminders] failed:", e.message));
}, 5 * 60 * 1000);

const paymentExpiryTimer = setInterval(() => {
  sweepExpiredRequests().catch((e) => console.error("[payment request expiry] failed:", e.message));
}, 5 * 60 * 1000);

// Keep SQLite WAL lean on low-memory cloud instances (e.g. Render 512MB Free tier)
const walCheckpointTimer = setInterval(() => {
  try { checkpointWal("PASSIVE"); } catch {}
}, 10 * 60 * 1000);

/* -----------------------------------------------------------------
   REST routes
----------------------------------------------------------------- */
app.use("/api/auth", authRoutes);
app.use("/api/chats", chatRoutes);
app.use("/api/chats", scheduledRoutes);
app.use("/api/scheduled", scheduledCancelRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/ai", aiModuleRoutes);
app.use("/api/users", userRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/devices", deviceRoutes);
app.use("/api/backup", backupRoutes);
app.use("/api/calls", callRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/communities", communityRoutes);
app.use("/api/channels", channelRoutes);
app.use("/api/business", businessRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/developer", developerRoutes);
app.use("/api/public", publicApiRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/watch", watchRoutes);
app.use("/api/arvr", arvrRoutes);
app.use("/api/contacts", contactsRoutes);
app.use("/api/statuses", statusRoutes);

// Production: serve the built frontend (frontend/dist) with proper cache headers
const FRONTEND_DIST = path.join(__dirname, "..", "frontend", "dist");
if (fs.existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST, {
    setHeaders: (res, filePath) => {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else if (/\.(html|webmanifest)$/i.test(filePath) || filePath.endsWith("sw.js")) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  }));
  app.get(/^\/(?!api\/|socket\.io\/|uploads\/).*/, (req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(FRONTEND_DIST, "index.html"));
  });
}

// Explicit JSON 404 for unknown API routes
app.use("/api", (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, next) => {
  logger.error("unhandled_request_error", { reqId: req.reqId, error: err?.message, path: req.path, method: req.method });
  res.status(500).json({ error: "Internal server error", requestId: req.reqId || null });
});

process.on("unhandledRejection", (reason) => {
  logger.error("process_unhandled_rejection", { error: reason?.message || String(reason) });
});
process.on("uncaughtException", (err) => {
  logger.error("process_uncaught_exception", { error: err?.message || String(err) });
});

async function shutdown(signal) {
  console.log(`\n[server] received ${signal}, shutting down gracefully...`);
  clearInterval(scheduledTimer);
  clearInterval(disappearingTimer);
  clearInterval(remindersTimer);
  clearInterval(paymentExpiryTimer);
  clearInterval(walCheckpointTimer);
  try { checkpointWal("TRUNCATE"); } catch {}
  await gracefulShutdownRealtime().catch(() => {});
  server.close(() => {
    console.log("[server] closed cleanly");
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

initDB().then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`\n========================================`);
    console.log(` Chatnova Realtime Server is LIVE!`);
    console.log(` Local:   http://localhost:${PORT}`);
    const lans = getLanUrls(PORT);
    for (const url of lans) {
      console.log(` Network: ${url}`);
    }
    console.log(` Health:  http://localhost:${PORT}/api/health`);
    console.log(`========================================\n`);
  });
});
