import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_DIR = path.join(__dirname, '../../logs');
const LOG_FILE = path.join(LOG_DIR, 'app.jsonl');

export async function logEvent(level, event, meta = {}) {
  const row = { ts: new Date().toISOString(), level, event, ...meta };
  try { await fs.mkdir(LOG_DIR, { recursive: true }); await fs.appendFile(LOG_FILE, JSON.stringify(row) + '\n'); } catch {}
  if (level === 'error') console.error('[observability]', event, meta.error || '');
  return row;
}
export const logger = {
  info: (event, meta) => logEvent('info', event, meta),
  warn: (event, meta) => logEvent('warn', event, meta),
  error: (event, meta) => logEvent('error', event, meta),
};

export async function readRecentLogs(limit = 100) {
  try {
    const text = await fs.readFile(LOG_FILE, 'utf8');
    return text.trim().split('\n').slice(-Math.min(Number(limit) || 100, 500)).map(x => JSON.parse(x));
  } catch { return []; }
}
