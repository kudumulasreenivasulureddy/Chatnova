import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_DIR = path.join(__dirname, '../../logs');
const LOG_FILE = path.join(LOG_DIR, 'app.jsonl');
const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2 MB cap on free-tier disks

const REDACTED_KEYS = new Set([
  'password', 'passwordhash', 'passwordsalt', 'token', 'accesstoken', 'refreshtoken',
  'secret', 'otp', 'code', 'codehash', 'pin', 'pinhash', 'pinsalt', 'authorization',
  'cipher', 'text', 'idtoken', 'apikey', 'privatekey',
]);

function sanitizeMeta(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 3) return obj;
  if (Array.isArray(obj)) return obj.slice(0, 20).map((v) => sanitizeMeta(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = sanitizeMeta(v, depth + 1);
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function rotateIfLarge() {
  try {
    const st = await fs.stat(LOG_FILE);
    if (st.size > MAX_LOG_BYTES) {
      const content = await fs.readFile(LOG_FILE, 'utf8');
      const tail = content.trim().split('\n').slice(-500).join('\n') + '\n';
      await fs.writeFile(LOG_FILE, tail);
    }
  } catch {}
}

export async function logEvent(level, event, meta = {}) {
  const safeMeta = sanitizeMeta(meta);
  const row = { ts: new Date().toISOString(), level, event, ...safeMeta };
  try {
    await fs.mkdir(LOG_DIR, { recursive: true });
    await rotateIfLarge();
    await fs.appendFile(LOG_FILE, JSON.stringify(row) + '\n');
  } catch {}
  if (level === 'error') console.error('[observability]', event, safeMeta.reqId || '', safeMeta.error || '');
  else if (level === 'warn') console.warn('[observability]', event, safeMeta.reqId || '', safeMeta.error || safeMeta.path || '');
  return row;
}

export const logger = {
  debug: (event, meta) => (process.env.LOG_LEVEL === 'debug' ? logEvent('debug', event, meta) : null),
  info: (event, meta) => logEvent('info', event, meta),
  warn: (event, meta) => logEvent('warn', event, meta),
  error: (event, meta) => logEvent('error', event, meta),
};

export async function readRecentLogs(limit = 100) {
  try {
    const text = await fs.readFile(LOG_FILE, 'utf8');
    return text.trim().split('\n').filter(Boolean).slice(-Math.min(Number(limit) || 100, 500)).map((x) => {
      try { return JSON.parse(x); } catch { return null; }
    }).filter(Boolean);
  } catch { return []; }
}
