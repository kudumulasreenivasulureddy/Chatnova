import { Router } from "express";
import appLockRoutes from "./applock.js";
import webauthnRoutes from "./webauthn.js";
import hiddenChatsRoutes from "./hiddenChats.js";
import privacyRoutes from "./privacy.js";
import blockingRoutes from "./blocking.js";
import reportsRoutes from "./reports.js";
import disappearingRoutes from "./disappearing.js";
import secretKeysRoutes from "./secretKeys.js";
import twoFactorRoutes from "./twoFactor.js";

const router = Router();

router.use("/app-lock", appLockRoutes);
router.use("/webauthn", webauthnRoutes);
router.use("/hidden-chats", hiddenChatsRoutes);
router.use("/privacy", privacyRoutes);
router.use("/blocking", blockingRoutes);
router.use("/reports", reportsRoutes);
router.use("/disappearing", disappearingRoutes);
router.use("/secret-keys", secretKeysRoutes);
router.use("/2fa", twoFactorRoutes);

export default router;
