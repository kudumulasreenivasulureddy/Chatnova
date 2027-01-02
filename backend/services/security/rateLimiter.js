// Simple in-memory rate limiter — no external service needed (no Redis account required).
// TODO(you): for a multi-instance production deployment, replace the in-memory Map with
// Redis (e.g. via `rate-limiter-flexible` + ioredis) so limits are shared across instances.
// For a single-instance deployment (fine for most small-to-medium apps), this is production-safe.

const buckets = new Map(); // key -> { count, windowStart }

/**
 * rateLimit({ windowMs, max, keyFn }) -> Express middleware
 * Returns 429 once `max` requests from the same key happen within `windowMs`.
 */
export function rateLimit({ windowMs, max, keyFn }) {
  return (req, res, next) => {
    const key = keyFn(req);
    const now = Date.now();
    const bucket = buckets.get(key);

    if (!bucket || now - bucket.windowStart > windowMs) {
      buckets.set(key, { count: 1, windowStart: now });
      return next();
    }

    bucket.count += 1;
    if (bucket.count > max) {
      const retryAfterSec = Math.ceil((bucket.windowStart + windowMs - now) / 1000);
      res.set("Retry-After", String(retryAfterSec));
      return res.status(429).json({ error: `Too many requests. Try again in ${retryAfterSec}s.` });
    }
    next();
  };
}

// Periodic cleanup so the Map doesn't grow forever (runs every 10 min).
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) {
    if (now - bucket.windowStart > 30 * 60 * 1000) buckets.delete(key);
  }
}, 10 * 60 * 1000);

// Pre-configured limiters for the specific brute-force-sensitive endpoints:
export const otpSendLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, max: 5, // 5 OTP requests per email/phone per 10 minutes
  keyFn: (req) => `otp-send:${String(req.body?.email || "").trim().toLowerCase() || req.body?.phone || req.ip}`,
});

export const otpVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, max: 8, // 8 verify attempts per email/phone per 10 minutes (covers typos)
  keyFn: (req) => `otp-verify:${String(req.body?.email || "").trim().toLowerCase() || req.body?.phone || req.ip}`,
});

export const loginPinLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, max: 6, // App Lock PIN attempts
  keyFn: (req) => `pin:${req.userId || req.ip}`,
});

export const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, // generous ceiling against basic scripted abuse
  keyFn: (req) => `api:${req.ip}`,
});

// V6: payment initiation is a higher-value target for abuse (scripted spam of send-money/
// request/split-bill attempts) than general API traffic — tighter, per-user limit.
export const paymentLimiter = rateLimit({
  windowMs: 60 * 1000, max: 15, // 15 payment-initiating actions per minute per user
  keyFn: (req) => `payment:${req.userId || req.ip}`,
});
