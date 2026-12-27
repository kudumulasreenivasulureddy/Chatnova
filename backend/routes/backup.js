import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { createBackup, listBackups, restoreBackup, activeProviderName } from "../services/backupService.js";

const router = Router();
router.use(requireAuth);

// GET /api/backup/status — which storage provider is active (local vs s3)
router.get("/status", (req, res) => {
  res.json({ provider: activeProviderName() });
});

// POST /api/backup/create
router.post("/create", async (req, res) => {
  try {
    const backup = await createBackup(req.userId);
    res.status(201).json(backup);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/backup/list
router.get("/list", async (req, res) => {
  const backups = await listBackups(req.userId);
  res.json(backups);
});

// POST /api/backup/restore/:id — returns the backup payload (chats + messages)
// NOTE: this endpoint returns the data rather than silently overwriting the live DB,
// so the frontend can show the user what will be restored before confirming.
router.post("/restore/:id", async (req, res) => {
  try {
    const data = await restoreBackup(req.userId, req.params.id);
    res.json(data);
  } catch (e) {
    res.status(404).json({ error: "Backup not found or unreadable: " + e.message });
  }
});

export default router;
