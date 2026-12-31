import crypto from "node:crypto";
import { logger } from "../services/observability/logger.js";

// Lightweight in-memory HTTP metrics + correlation ID middleware (zero external deps).
let totalRequests = 0;
let apiErrors = 0;
let clientErrors4xx = 0;
let lastErrorAt = null;
let lastErrorReqId = null;
let latencySumMs = 0;
let latencyCount = 0;

function resolveRequestId(headerVal) {
  const raw = String(headerVal || "").trim();
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(raw)) return raw;
  return crypto.randomUUID();
}

export function metricsMiddleware(req, res, next) {
  if (!req.path.startsWith("/api/")) return next();
  const reqId = resolveRequestId(req.headers["x-request-id"]);
  req.reqId = reqId;
  res.setHeader("X-Request-Id", reqId);

  const start = performance.now();
  totalRequests += 1;

  res.on("finish", () => {
    const dur = performance.now() - start;
    latencySumMs += dur;
    latencyCount += 1;
    if (res.statusCode >= 500) {
      apiErrors += 1;
      lastErrorAt = Date.now();
      lastErrorReqId = reqId;
      logger.error("http_5xx", { reqId, method: req.method, path: req.path, statusCode: res.statusCode, durationMs: Number(dur.toFixed(1)) });
    } else if (res.statusCode >= 400 && res.statusCode !== 401 && res.statusCode !== 404) {
      clientErrors4xx += 1;
    } else if (dur > 1500) {
      logger.warn("http_slow_request", { reqId, method: req.method, path: req.path, statusCode: res.statusCode, durationMs: Number(dur.toFixed(1)) });
    }
  });
  next();
}

export function getHttpMetrics() {
  return {
    totalApiRequests: totalRequests,
    serverErrors5xx: apiErrors,
    clientErrors4xx,
    lastErrorAt,
    lastErrorReqId,
    avgApiLatencyMs: latencyCount > 0 ? Number((latencySumMs / latencyCount).toFixed(2)) : 0,
  };
}
