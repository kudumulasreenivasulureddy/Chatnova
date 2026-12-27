import { Router } from "express";
import sendRoutes from "./send.js";
import requestsRoutes from "./requests.js";
import qrRoutes from "./qr.js";
import transactionsRoutes from "./transactions.js";
import splitBillsRoutes from "./splitBills.js";
import refundsRoutes from "./refunds.js";
import businessRoutes from "./business.js";

const router = Router();

// NOTE: webhooks.js is intentionally NOT mounted here — it needs express.raw() instead
// of express.json(), and must be registered before the app-wide JSON parser. See
// server.js, which mounts routes/payments/webhooks.js directly and separately.

router.use("/", sendRoutes);           // /api/payments/send, /api/payments/send/:id/status, /api/payments/provider-info
router.use("/requests", requestsRoutes);
router.use("/qr", qrRoutes);
router.use("/transactions", transactionsRoutes);
router.use("/split-bills", splitBillsRoutes);
router.use("/refunds", refundsRoutes);
router.use("/business", businessRoutes);

export default router;
