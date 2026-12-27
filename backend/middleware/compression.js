import zlib from "node:zlib";

// Zero-dependency gzip compression middleware for JSON/text/HTML/JS/CSS responses.
// Reduces payload size by ~65-80% on mobile networks and Render free tier.
export function gzipCompression(req, res, next) {
  const accept = req.headers["accept-encoding"] || "";
  if (!accept.includes("gzip") || req.method === "HEAD") return next();
  // Never buffer/compress SSE streams or already-compressed media
  if (req.path.startsWith("/api/realtime/db/stream") || req.path.startsWith("/uploads/")) return next();

  const origSend = res.send.bind(res);
  res.send = (body) => {
    try {
      const contentType = String(res.getHeader("Content-Type") || "");
      const alreadyEncoded = res.getHeader("Content-Encoding");
      const isCompressible =
        typeof body === "string" ||
        Buffer.isBuffer(body)
          ? /json|text|javascript|xml|svg/i.test(contentType) || contentType === ""
          : false;

      if (!alreadyEncoded && isCompressible) {
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
        if (buf.length >= 1024) {
          const gz = zlib.gzipSync(buf, { level: 6 });
          res.setHeader("Content-Encoding", "gzip");
          res.setHeader("Vary", "Accept-Encoding");
          res.setHeader("Content-Length", gz.length);
          return origSend(gz);
        }
      }
    } catch {}
    return origSend(body);
  };
  next();
}
