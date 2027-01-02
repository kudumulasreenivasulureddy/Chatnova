import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { v4 as uuid } from "uuid";
import { db } from "../db.js";
import { backupConfig, isS3Configured } from "../config/storage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localBackupDir = path.join(__dirname, "..", "backups");

function safeBackupName(backupId) {
  if (typeof backupId !== "string" || !/^[A-Za-z0-9._-]+\.json$/.test(backupId)) throw new Error("Invalid backup id");
  return backupId;
}

/* ---------------------------------------------------------------
   Provider interface (all providers implement these 3 methods):
     upload(userId, filename, jsonData) -> { id, url, provider }
     list(userId) -> [{ id, filename, createdAt, size }]
     download(userId, backupId) -> jsonData
--------------------------------------------------------------- */

const localProvider = {
  name: "local",
  async upload(userId, filename, jsonData) {
    const userDir = path.join(localBackupDir, userId);
    await fs.mkdir(userDir, { recursive: true });
    const filepath = path.join(userDir, filename);
    await fs.writeFile(filepath, JSON.stringify(jsonData, null, 2), "utf-8");
    return { id: filename, url: `local://${filepath}`, provider: "local" };
  },
  async list(userId) {
    const userDir = path.join(localBackupDir, userId);
    try {
      const files = await fs.readdir(userDir);
      const stats = await Promise.all(
        files.map(async (f) => {
          const st = await fs.stat(path.join(userDir, f));
          return { id: f, filename: f, createdAt: st.mtimeMs, size: st.size };
        })
      );
      return stats.sort((a, b) => b.createdAt - a.createdAt);
    } catch {
      return [];
    }
  },
  async download(userId, backupId) {
    const safeId = safeBackupName(backupId);
    const userDir = path.resolve(localBackupDir, String(userId));
    const filepath = path.resolve(userDir, safeId);
    if (!filepath.startsWith(userDir + path.sep)) throw new Error("Invalid backup id");
    const raw = await fs.readFile(filepath, "utf-8");
    return JSON.parse(raw);
  },
};

// TODO(you): once S3_* env vars are set (see config/storage.js), this provider activates.
// Requires: npm install @aws-sdk/client-s3  (not installed by default to keep the base
// project dependency-light — add it when you're ready to use real cloud storage).
const s3Provider = {
  name: "s3",
  async upload(userId, filename, jsonData) {
    throw new Error(
      "S3 backup provider selected but not yet wired up. Run `npm install @aws-sdk/client-s3` " +
      "in backend/, then implement upload() here using PutObjectCommand. " +
      "Falling back to local storage until then — see backupService.getProvider()."
    );
  },
  async list() { throw new Error("S3 provider not implemented yet."); },
  async download() { throw new Error("S3 provider not implemented yet."); },
};

function getProvider() {
  // Auto-falls-back to local until real S3 credentials + the AWS SDK are wired in.
  return isS3Configured() ? s3Provider : localProvider;
}

function safeUserForBackup(u) {
  if (!u) return null;
  const { passwordHash, passwordSalt, ...safe } = u;
  if (safe.appLock) {
    const { pinHash, pinSalt, ...safeLock } = safe.appLock;
    safe.appLock = safeLock;
  }
  if (safe.twoFactor) {
    const { secret, pendingSecret, backupCodesHashed, ...safe2fa } = safe.twoFactor;
    safe.twoFactor = safe2fa;
  }
  return safe;
}

export async function createBackup(userId) {
  await db.read();
  const chatIds = db.data.chats.filter((c) => c.members.includes(userId)).map((c) => c.id);
  const payload = {
    exportedAt: Date.now(),
    user: safeUserForBackup(db.data.users.find((u) => u.id === userId)),
    chats: db.data.chats.filter((c) => chatIds.includes(c.id)),
    messages: db.data.messages.filter((m) => chatIds.includes(m.chatId)),
  };
  const filename = `backup-${Date.now()}-${uuid().slice(0, 8)}.json`;
  const provider = getProvider();

  try {
    const result = await provider.upload(userId, filename, payload);
    return { ...result, createdAt: Date.now(), messageCount: payload.messages.length };
  } catch (e) {
    if (provider.name !== "local") {
      // Graceful fallback so the feature still works end-to-end without cloud creds.
      const result = await localProvider.upload(userId, filename, payload);
      return { ...result, createdAt: Date.now(), messageCount: payload.messages.length, warning: e.message };
    }
    throw e;
  }
}

export async function listBackups(userId) {
  return getProvider().list(userId).catch(() => localProvider.list(userId));
}

export async function restoreBackup(userId, backupId) {
  const provider = getProvider();
  try {
    return await provider.download(userId, backupId);
  } catch {
    return localProvider.download(userId, backupId);
  }
}

export function activeProviderName() {
  return getProvider().name;
}
