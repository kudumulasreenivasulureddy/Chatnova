import { Router } from "express";
import express from "express";
import { handleWebhook, WebhookError } from "../../services/payments/webhookService.js";

const router = Router();

// CRITICAL: signature verification (HMAC) must run over the exact raw bytes the
// provider signed — if this body were already JSON-parsed and re-serialized, whitespace/
// key-ordering differences would break every real provider's signature check. This is
// why this router uses express.raw() instead of the app-wide express.json(), and why
// server.js mounts it BEFORE the global JSON body parser (see server.js comments).
router.use(express.raw({ type: "application/json" }));

async function handle(providerName, req, res) {
  try {
    const result = await handleWebhook(req.app.get("io"), providerName, { rawBody: req.body, headers: req.headers });
    // Always respond 200 quickly once verified+processed (or recognized as a duplicate)
    // — providers retry on non-2xx responses, and retrying an already-processed event
    // is exactly what the idempotency check exists to handle gracefully, not something
    // to bounce back to the provider as an error.
    res.status(200).json(result);
  } catch (e) {
    const status = e instanceof WebhookError ? e.statusCode : 500;
    res.status(status).json({ error: e.message });
  }
}

router.post("/mock", (req, res) => handle("mock", req, res));
router.post("/razorpay", (req, res) => handle("razorpay", req, res));
router.post("/stripe", (req, res) => handle("stripe", req, res));

export default router;
