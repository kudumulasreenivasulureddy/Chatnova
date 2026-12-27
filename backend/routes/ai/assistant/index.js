import { Router } from "express";
import "../../../services/ai/assistant/executors.js"; // MUST be imported so registerExecutor() calls run before any action is confirmed

import chatRoutes from "./chat.js";
import actionsRoutes from "./actions.js";
import memoryRoutes from "./memory.js";
import tasksRoutes from "./tasks.js";
import notesRoutes from "./notes.js";
import auditRoutes from "./audit.js";
import usageRoutes from "./usage.js";
import preferencesRoutes from "./preferences.js";
import documentsRoutes from "./documents.js";
import plannerRoutes from "./planner.js";
import dailySummaryRoutes from "./dailysummary.js";
import calendarRoutes from "./calendar.js";
import riskRoutes from "./risk.js";

const router = Router();

router.use("/", chatRoutes);              // /conversation, /message
router.use("/actions", actionsRoutes);
router.use("/memory", memoryRoutes);
router.use("/tasks", tasksRoutes);
router.use("/notes", notesRoutes);
router.use("/audit", auditRoutes);
router.use("/usage", usageRoutes);
router.use("/preferences", preferencesRoutes);
router.use("/documents", documentsRoutes);
router.use("/planner", plannerRoutes);
router.use("/daily-summary", dailySummaryRoutes);
router.use("/calendar", calendarRoutes);
router.use("/risk", riskRoutes);

export default router;
