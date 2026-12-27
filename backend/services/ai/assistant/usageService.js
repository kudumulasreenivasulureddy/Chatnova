import { db } from "../../../db.js";

const DAILY_REQUEST_LIMIT = Number(process.env.AI_DAILY_REQUEST_LIMIT) || 100;
const MAX_PROMPT_CHARS = Number(process.env.AI_MAX_PROMPT_CHARS) || 4000; // rough input-length guard

function today() {
  return new Date().toISOString().slice(0, 10);
}

export function validatePromptLength(text) {
  if (text && text.length > MAX_PROMPT_CHARS) {
    throw new Error(`Input too long (${text.length} chars, max ${MAX_PROMPT_CHARS}) — try shortening it.`);
  }
}

export async function checkAndRecordUsage(userId, estimatedTokens = 1) {
  await db.read();
  db.data.aiUsage ||= [];
  const date = today();
  let entry = db.data.aiUsage.find((u) => u.userId === userId && u.date === date);

  if (!entry) {
    entry = { userId, date, requestCount: 0, tokenEstimate: 0 };
    db.data.aiUsage.push(entry);
  }

  if (entry.requestCount >= DAILY_REQUEST_LIMIT) {
    throw new Error(`Daily AI usage limit reached (${DAILY_REQUEST_LIMIT} requests). Try again tomorrow, or ask an admin to raise AI_DAILY_REQUEST_LIMIT.`);
  }

  entry.requestCount += 1;
  entry.tokenEstimate += estimatedTokens;
  await db.write();

  return { requestCount: entry.requestCount, limit: DAILY_REQUEST_LIMIT, remaining: DAILY_REQUEST_LIMIT - entry.requestCount };
}

export async function getUsage(userId) {
  await db.read();
  const date = today();
  const entry = db.data.aiUsage.find((u) => u.userId === userId && u.date === date);
  return {
    date, requestCount: entry?.requestCount || 0, tokenEstimate: entry?.tokenEstimate || 0,
    limit: DAILY_REQUEST_LIMIT, remaining: DAILY_REQUEST_LIMIT - (entry?.requestCount || 0),
  };
}

// Simple retry wrapper for provider calls — real providers can rate-limit/timeout;
// this gives AI features one automatic retry with backoff instead of failing outright
// on a transient blip, without ever retrying forever or hiding a real config error.
export async function withRetry(fn, { retries = 1, delayMs = 500 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try { return await fn(); }
    catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}
