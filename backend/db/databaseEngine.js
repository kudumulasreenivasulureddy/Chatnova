import fs from "fs";
import path from "path";
import crypto from "crypto";
import { EventEmitter } from "events";
import { fileURLToPath } from "url";

import { createPostgresStateStore } from "./postgresAdapter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");
const BACKUP_DIR = path.join(__dirname, "..", "backups");

// Collections tracked in the normalized rt_records index & rt_change_log (CDC stream).
export const REALTIME_COLLECTIONS = [
  "users",
  "chats",
  "messages",
  "statuses",
  "notifications",
  "tasks",
  "notes",
  "events",
  "contacts",
  "calls",
  "transactions",
  "communities",
  "channels",
  "channelPosts",
  "businesses",
  "products",
];

// Sensitive collections/fields that must never emit raw values in change feeds.
const PRIVATE_FIELDS = {
  users: ["appLock", "twoFactor", "webauthnCredentials", "passwordHash", "passwordSalt", "email", "phone"],
};

let pgStateStore = null;

const changeBus = new EventEmitter();
changeBus.setMaxListeners(200);

let sqliteDb = null;
let engineMode = "uninitialized"; // 'sqlite-wal' | 'json-fallback' | 'postgres'
let activeDbFile = null;
let latestSeq = 0;
let lastWriteAt = null;
let totalWrites = 0;

// In-memory checksums of previously persisted records for fast diff-based CDC.
// Map<collection, Map<recordId, { hash, chatId, ownerId }>>
const prevIndex = new Map();

function sanitizeForFeed(collection, record) {
  if (!record || typeof record !== "object") return null;
  const hidden = PRIVATE_FIELDS[collection];
  if (!hidden) return record;
  const copy = { ...record };
  for (const k of hidden) delete copy[k];
  return copy;
}

function recordKey(record) {
  if (!record || typeof record !== "object") return null;
  if (record.id) return String(record.id);
  if (record.chatId && record.userId) return `${record.chatId}:${record.userId}`;
  if (record.userId && record.date) return `${record.userId}:${record.date}`;
  return null;
}

function recordOwner(collection, record) {
  if (!record || typeof record !== "object") return null;
  if (collection === "users") return record.id || null;
  if (collection === "contacts") return record.ownerId || null;
  if (collection === "messages") return record.from || null;
  return record.userId || record.ownerId || record.creatorId || record.senderId || record.authorId || null;
}

function recordChatId(collection, record) {
  if (!record || typeof record !== "object") return null;
  if (collection === "chats") return record.id || null;
  return record.chatId || null;
}

function hashJson(str) {
  return crypto.createHash("sha1").update(str).digest("hex");
}

function ensureDirs(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function resolvePaths() {
  const custom = process.env.DB_PATH;
  const jsonFile = custom && custom.endsWith(".json")
    ? custom
    : path.join(DATA_DIR, "db.json");
  const sqliteFile = process.env.SQLITE_DB_PATH
    ? process.env.SQLITE_DB_PATH
    : (custom && /\.(db|sqlite|sqlite3)$/i.test(custom)
      ? custom
      : path.join(path.dirname(jsonFile), "chatnova.db"));
  return { jsonFile, sqliteFile };
}

function createSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS rt_schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS kv_collections (
      collection TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rt_records (
      collection TEXT NOT NULL,
      record_id TEXT NOT NULL,
      owner_id TEXT,
      chat_id TEXT,
      data_json TEXT NOT NULL,
      hash TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (collection, record_id)
    );

    CREATE INDEX IF NOT EXISTS idx_rt_records_col_updated
      ON rt_records (collection, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_rt_records_col_chat
      ON rt_records (collection, chat_id);
    CREATE INDEX IF NOT EXISTS idx_rt_records_col_owner
      ON rt_records (collection, owner_id);

    CREATE TABLE IF NOT EXISTS rt_change_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      collection TEXT NOT NULL,
      record_id TEXT NOT NULL,
      op TEXT NOT NULL CHECK (op IN ('insert', 'update', 'delete')),
      owner_id TEXT,
      chat_id TEXT,
      payload_json TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rt_changelog_col_seq
      ON rt_change_log (collection, seq);
    CREATE INDEX IF NOT EXISTS idx_rt_changelog_chat_seq
      ON rt_change_log (chat_id, seq);
  `);
}

function seedPrevIndexFromSqlite(db) {
  prevIndex.clear();
  const rows = db.prepare("SELECT collection, record_id, hash, chat_id, owner_id FROM rt_records").all();
  for (const r of rows) {
    if (!prevIndex.has(r.collection)) prevIndex.set(r.collection, new Map());
    prevIndex.get(r.collection).set(r.record_id, {
      hash: r.hash,
      chatId: r.chat_id,
      ownerId: r.owner_id,
    });
  }
  const seqRow = db.prepare("SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM rt_change_log").get();
  latestSeq = Number(seqRow?.maxSeq || 0);
}

function writeSnapshotTransactional(db, data, { emitEvents = true } = {}) {
  const now = Date.now();
  const emitted = [];

  const upsertKv = db.prepare(`
    INSERT INTO kv_collections (collection, data_json, version, updated_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(collection) DO UPDATE SET
      data_json = excluded.data_json,
      version = kv_collections.version + 1,
      updated_at = excluded.updated_at
  `);

  const upsertRec = db.prepare(`
    INSERT INTO rt_records (collection, record_id, owner_id, chat_id, data_json, hash, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(collection, record_id) DO UPDATE SET
      owner_id = excluded.owner_id,
      chat_id = excluded.chat_id,
      data_json = excluded.data_json,
      hash = excluded.hash,
      version = rt_records.version + 1,
      updated_at = excluded.updated_at
  `);

  const deleteRec = db.prepare("DELETE FROM rt_records WHERE collection = ? AND record_id = ?");

  const insertChange = db.prepare(`
    INSERT INTO rt_change_log (collection, record_id, op, owner_id, chat_id, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec("BEGIN IMMEDIATE");
  try {
    const collections = Object.keys(data || {});
    for (const col of collections) {
      const value = data[col];
      const isRt = REALTIME_COLLECTIONS.includes(col) && Array.isArray(value);

      if (!isRt) {
        // Non-realtime or object collections (otps, otpAttempts, sessions, etc.)
        upsertKv.run(col, JSON.stringify(value ?? null), now);
        continue;
      }

      // Store in rt_records with diff-based CDC logging
      if (!prevIndex.has(col)) prevIndex.set(col, new Map());
      const oldMap = prevIndex.get(col);
      const seenIds = new Set();

      for (const item of value) {
        const rid = recordKey(item);
        if (!rid) continue;
        seenIds.add(rid);

        const rawJson = JSON.stringify(item);
        const h = hashJson(rawJson);
        const ownerId = recordOwner(col, item);
        const chatId = recordChatId(col, item);
        const prev = oldMap.get(rid);

        if (!prev) {
          upsertRec.run(col, rid, ownerId, chatId, rawJson, h, now, now);
          oldMap.set(rid, { hash: h, chatId, ownerId });
          if (emitEvents) {
            const safe = sanitizeForFeed(col, item);
            const info = insertChange.run(col, rid, "insert", ownerId, chatId, JSON.stringify(safe), now);
            latestSeq = Number(info.lastInsertRowid);
            emitted.push({ seq: latestSeq, collection: col, recordId: rid, op: "insert", ownerId, chatId, data: safe, createdAt: now });
          }
        } else if (prev.hash !== h) {
          upsertRec.run(col, rid, ownerId, chatId, rawJson, h, now, now);
          oldMap.set(rid, { hash: h, chatId, ownerId });
          if (emitEvents) {
            const safe = sanitizeForFeed(col, item);
            const info = insertChange.run(col, rid, "update", ownerId, chatId, JSON.stringify(safe), now);
            latestSeq = Number(info.lastInsertRowid);
            emitted.push({ seq: latestSeq, collection: col, recordId: rid, op: "update", ownerId, chatId, data: safe, createdAt: now });
          }
        }
      }

      // Detect deletes
      for (const [oldId, meta] of Array.from(oldMap.entries())) {
        if (!seenIds.has(oldId)) {
          deleteRec.run(col, oldId);
          oldMap.delete(oldId);
          if (emitEvents) {
            const info = insertChange.run(col, oldId, "delete", meta.ownerId, meta.chatId, null, now);
            latestSeq = Number(info.lastInsertRowid);
            emitted.push({ seq: latestSeq, collection: col, recordId: oldId, op: "delete", ownerId: meta.ownerId, chatId: meta.chatId, data: null, createdAt: now });
          }
        }
      }
    }

    db.exec("COMMIT");
    lastWriteAt = now;
    totalWrites += 1;
  } catch (err) {
    try { db.exec("ROLLBACK"); } catch {}
    throw err;
  }

  // Keep rt_change_log bounded (last 20,000 events)
  if (totalWrites % 200 === 0 && latestSeq > 20000) {
    try {
      db.prepare("DELETE FROM rt_change_log WHERE seq < ?").run(latestSeq - 20000);
    } catch {}
  }

  // Emit change events AFTER transaction commits
  for (const evt of emitted) {
    changeBus.emit("change", evt);
    changeBus.emit(`change:${evt.collection}`, evt);
  }
  return emitted;
}

function hydrateFromSqlite(db, defaultData) {
  const result = structuredClone(defaultData);

  // Load non-realtime / KV collections
  const kvRows = db.prepare("SELECT collection, data_json FROM kv_collections").all();
  for (const row of kvRows) {
    try {
      result[row.collection] = JSON.parse(row.data_json);
    } catch {}
  }

  // Load normalized realtime collections
  for (const col of REALTIME_COLLECTIONS) {
    result[col] = [];
  }
  const recRows = db.prepare("SELECT collection, data_json FROM rt_records ORDER BY created_at ASC, rowid ASC").all();
  for (const row of recRows) {
    if (!Array.isArray(result[row.collection])) result[row.collection] = [];
    try {
      result[row.collection].push(JSON.parse(row.data_json));
    } catch {}
  }

  return result;
}

export async function createDatabaseEngine(defaultData) {
  const { jsonFile, sqliteFile } = resolvePaths();
  ensureDirs(sqliteFile);

  // Try built-in node:sqlite (Node 22.5+ / Node 24)
  try {
    const sqlite = await import("node:sqlite");
    const db = new sqlite.DatabaseSync(sqliteFile);
    createSchema(db);
    sqliteDb = db;
    activeDbFile = sqliteFile;
    engineMode = "sqlite-wal";

    // Check if DB is empty and auto-migrate existing db.json once!
    const countKv = db.prepare("SELECT COUNT(*) AS n FROM kv_collections").get()?.n || 0;
    const countRec = db.prepare("SELECT COUNT(*) AS n FROM rt_records").get()?.n || 0;
    const migratedMeta = db.prepare("SELECT value FROM rt_schema_meta WHERE key = 'migrated_from_json'").get();

    // If DATABASE_URL is set, use PostgreSQL as permanent cloud persistence across restarts/deploys.
    if (process.env.DATABASE_URL) {
      const store = await createPostgresStateStore();
      if (store.enabled) {
        pgStateStore = store;
        try {
          const remoteState = await store.loadState();
          if (remoteState && typeof remoteState === "object") {
            const merged = { ...structuredClone(defaultData), ...remoteState };
            writeSnapshotTransactional(db, merged, { emitEvents: false });
            console.log("[database] Hydrated full persistent state from PostgreSQL (DATABASE_URL)");
          } else {
            console.log("[database] PostgreSQL store connected (empty) — will persist all writes");
          }
        } catch (e) {
          console.warn("[database] Could not load initial PostgreSQL state:", e.message);
        }
      }
    }

    if (!pgStateStore && countKv === 0 && countRec === 0 && !migratedMeta && fs.existsSync(jsonFile)) {
      try {
        const raw = fs.readFileSync(jsonFile, "utf8").trim();
        if (raw) {
          const parsed = JSON.parse(raw);
          const merged = { ...structuredClone(defaultData), ...parsed };
          writeSnapshotTransactional(db, merged, { emitEvents: false });
          db.prepare("INSERT OR REPLACE INTO rt_schema_meta (key, value, updated_at) VALUES (?, ?, ?)")
            .run("migrated_from_json", jsonFile, Date.now());
          console.log(`[database] Migrated existing data from ${path.basename(jsonFile)} -> ${path.basename(sqliteFile)} (SQLite WAL)`);
        }
      } catch (e) {
        console.warn("[database] Could not migrate db.json, starting fresh:", e.message);
      }
    }

    seedPrevIndexFromSqlite(db);

    return {
      mode: engineMode,
      filePath: sqliteFile,
      async read() {
        return hydrateFromSqlite(db, defaultData);
      },
      async write(data) {
        writeSnapshotTransactional(db, data, { emitEvents: true });
        if (pgStateStore?.enabled) {
          try {
            await pgStateStore.saveState(data);
          } catch (e) {
            console.warn("[database] PostgreSQL saveState failed:", e.message);
          }
        }
      },
    };
  } catch (err) {
    // Graceful fallback for older Node runtimes (e.g. Node 20 without node:sqlite)
    console.warn(`[database] node:sqlite unavailable (${err.message}); using serialized JSON engine at ${jsonFile}`);
    const { Low } = await import("lowdb");
    const { JSONFile } = await import("lowdb/node");
    ensureDirs(jsonFile);
    const low = new Low(new JSONFile(jsonFile), structuredClone(defaultData));
    engineMode = "json-fallback";
    activeDbFile = jsonFile;

    return {
      mode: engineMode,
      filePath: jsonFile,
      async read() {
        await low.read();
        return low.data || structuredClone(defaultData);
      },
      async write(data) {
        low.data = data;
        await low.write();
        lastWriteAt = Date.now();
        totalWrites += 1;
        latestSeq += 1;
        changeBus.emit("change", {
          seq: latestSeq,
          collection: "*",
          recordId: "*",
          op: "update",
          ownerId: null,
          chatId: null,
          data: null,
          createdAt: lastWriteAt,
        });
      },
    };
  }
}

export function onDbChange(handler, collection = null) {
  const event = collection ? `change:${collection}` : "change";
  changeBus.on(event, handler);
  return () => changeBus.off(event, handler);
}

export function getLatestChangeSeq() {
  return latestSeq;
}

export function getDbEngineInfo() {
  let fileSizeBytes = 0;
  let walSizeBytes = 0;
  try {
    if (activeDbFile && fs.existsSync(activeDbFile)) fileSizeBytes = fs.statSync(activeDbFile).size;
    if (activeDbFile && fs.existsSync(`${activeDbFile}-wal`)) walSizeBytes = fs.statSync(`${activeDbFile}-wal`).size;
  } catch {}

  let journalMode = engineMode;
  let pageSize = null;
  if (sqliteDb) {
    try {
      journalMode = sqliteDb.prepare("PRAGMA journal_mode").get()?.journal_mode || "wal";
      pageSize = sqliteDb.prepare("PRAGMA page_size").get()?.page_size || null;
    } catch {}
  }

  return {
    engine: engineMode,
    postgresConfigured: Boolean(process.env.DATABASE_URL),
    postgresSynced: Boolean(pgStateStore?.enabled),
    journalMode,
    pageSize,
    fileName: activeDbFile ? path.basename(activeDbFile) : null,
    fileSizeBytes,
    walSizeBytes,
    latestSeq,
    lastWriteAt,
    totalWrites,
    realtimeCollections: REALTIME_COLLECTIONS,
  };
}

export function getCollectionStats() {
  const counts = {};
  if (sqliteDb) {
    const recRows = sqliteDb.prepare("SELECT collection, COUNT(*) AS cnt FROM rt_records GROUP BY collection").all();
    for (const col of REALTIME_COLLECTIONS) counts[col] = 0;
    for (const r of recRows) counts[r.collection] = Number(r.cnt);
    const kvRows = sqliteDb.prepare("SELECT collection, version, updated_at FROM kv_collections").all();
    const kvMeta = {};
    for (const r of kvRows) kvMeta[r.collection] = { version: Number(r.version), updatedAt: Number(r.updated_at) };
    const totalEvents = sqliteDb.prepare("SELECT COUNT(*) AS n FROM rt_change_log").get()?.n || 0;
    return { counts, kvMeta, totalEvents: Number(totalEvents), latestSeq };
  }
  return { counts, kvMeta: {}, totalEvents: 0, latestSeq };
}

export function getChangeFeed({ collection = null, sinceSeq = 0, limit = 100 } = {}) {
  if (!sqliteDb) return [];
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 250);
  const since = Math.max(Number(sinceSeq) || 0, 0);

  let rows;
  if (collection) {
    rows = sqliteDb.prepare(`
      SELECT seq, collection, record_id, op, owner_id, chat_id, payload_json, created_at
      FROM rt_change_log
      WHERE collection = ? AND seq > ?
      ORDER BY seq ASC
      LIMIT ?
    `).all(collection, since, safeLimit);
  } else {
    rows = sqliteDb.prepare(`
      SELECT seq, collection, record_id, op, owner_id, chat_id, payload_json, created_at
      FROM rt_change_log
      WHERE seq > ?
      ORDER BY seq ASC
      LIMIT ?
    `).all(since, safeLimit);
  }

  return rows.map((r) => ({
    seq: Number(r.seq),
    collection: r.collection,
    recordId: r.record_id,
    op: r.op,
    ownerId: r.owner_id,
    chatId: r.chat_id,
    data: r.payload_json ? JSON.parse(r.payload_json) : null,
    createdAt: Number(r.created_at),
  }));
}

export function queryIndexedCollection({ collection, chatId = null, ownerId = null, since = 0, limit = 50, offset = 0 }) {
  if (!sqliteDb) return null;
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const sinceTs = Number(since) || 0;

  const clauses = ["collection = ?"];
  const params = [collection];
  if (chatId) { clauses.push("chat_id = ?"); params.push(chatId); }
  if (ownerId) { clauses.push("owner_id = ?"); params.push(ownerId); }
  if (sinceTs > 0) { clauses.push("updated_at > ?"); params.push(sinceTs); }

  const sql = `
    SELECT record_id, data_json, version, created_at, updated_at
    FROM rt_records
    WHERE ${clauses.join(" AND ")}
    ORDER BY updated_at DESC
    LIMIT ? OFFSET ?
  `;
  const rows = sqliteDb.prepare(sql).all(...params, safeLimit, safeOffset);
  return rows.map((r) => ({
    ...JSON.parse(r.data_json),
    _meta: { version: Number(r.version), updatedAt: Number(r.updated_at) },
  }));
}

export function listDbSnapshots() {
  ensureDirs(activeDbFile || path.join(DATA_DIR, "chatnova.db"));
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR)
    .filter((f) => /\.(db|sqlite|json)$/i.test(f))
    .map((filename) => {
      const st = fs.statSync(path.join(BACKUP_DIR, filename));
      return { filename, sizeBytes: st.size, createdAt: st.mtimeMs };
    })
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 50);
}

export function checkpointWal(mode = "PASSIVE") {
  if (!sqliteDb) return { ok: false, engine: engineMode, reason: "SQLite WAL engine not active" };
  const allowed = ["PASSIVE", "FULL", "RESTART", "TRUNCATE"];
  const safeMode = allowed.includes(String(mode).toUpperCase()) ? String(mode).toUpperCase() : "PASSIVE";
  const row = sqliteDb.prepare(`PRAGMA wal_checkpoint(${safeMode})`).get();
  return {
    ok: true,
    engine: engineMode,
    mode: safeMode,
    busy: Number(row?.busy || 0),
    logFrames: Number(row?.log || 0),
    checkpointedFrames: Number(row?.checkpointed || 0),
    latestSeq,
  };
}

export async function createDbSnapshot(label = "manual") {
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  ensureDirs(activeDbFile || path.join(DATA_DIR, "chatnova.db"));

  if (sqliteDb) {
    const safeLabel = String(label || "manual").replace(/[^a-z0-9_-]/gi, "").slice(0, 24) || "manual";
    const filename = `chatnova-${safeLabel}-${ts}.db`;
    const target = path.join(BACKUP_DIR, filename);
    // Online atomic snapshot using VACUUM INTO (does not block concurrent readers)
    const escaped = target.replace(/'/g, "''");
    sqliteDb.exec(`VACUUM INTO '${escaped}'`);
    const stat = fs.statSync(target);
    return {
      ok: true,
      engine: engineMode,
      filename,
      sizeBytes: stat.size,
      createdAt: Date.now(),
      latestSeq,
    };
  }

  // JSON fallback snapshot
  const filename = `chatnova-fallback-${ts}.json`;
  const target = path.join(BACKUP_DIR, filename);
  if (activeDbFile && fs.existsSync(activeDbFile)) {
    fs.copyFileSync(activeDbFile, target);
  }
  const stat = fs.existsSync(target) ? fs.statSync(target) : { size: 0 };
  return {
    ok: true,
    engine: engineMode,
    filename,
    sizeBytes: stat.size,
    createdAt: Date.now(),
    latestSeq,
  };
}
