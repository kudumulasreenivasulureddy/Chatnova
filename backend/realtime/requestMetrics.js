// Lightweight in-memory HTTP metrics tracker (zero external deps).
let totalRequests = 0;
let apiErrors = 0;
let lastErrorAt = null;
let latencySumMs = 0;
let latencyCount = 0;

export function metricsMiddleware(req, res, next) {
  if (!req.path.startsWith("/api/")) return next();
  const start = performance.now();
  totalRequests += 1;

  res.on("finish", () => {
    const dur = performance.now() - start;
    latencySumMs += dur;
    latencyCount += 1;
    if (res.statusCode >= 500) {
      apiErrors += 1;
      lastErrorAt = Date.now();
    }
  });
  next();
}

export function getHttpMetrics() {
  return {
    totalApiRequests: totalRequests,
    serverErrors5xx: apiErrors,
    lastErrorAt,
    avgApiLatencyMs: latencyCount > 0 ? Number((latencySumMs / latencyCount).toFixed(2)) : 0,
  };
}
