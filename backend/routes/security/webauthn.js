import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import {
  startRegistration, finishRegistration, startAuthentication, finishAuthentication,
  listCredentials, removeCredential,
} from "../../services/security/webauthnService.js";

const router = Router();
router.use(requireAuth);

// POST /api/security/webauthn/register/start
router.post("/register/start", async (req, res) => {
  try {
    res.json(await startRegistration(req.userId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/security/webauthn/register/finish  { response, deviceName }
router.post("/register/finish", async (req, res) => {
  try {
    res.json(await finishRegistration(req.userId, req.body.response, req.body.deviceName));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/security/webauthn/auth/start
router.post("/auth/start", async (req, res) => {
  try {
    res.json(await startAuthentication(req.userId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /api/security/webauthn/auth/finish  { response }
router.post("/auth/finish", async (req, res) => {
  try {
    res.json(await finishAuthentication(req.userId, req.body.response));
  } catch (e) {
    res.status(401).json({ error: e.message });
  }
});

// GET /api/security/webauthn/credentials
router.get("/credentials", async (req, res) => {
  res.json(await listCredentials(req.userId));
});

// DELETE /api/security/webauthn/credentials/:id
router.delete("/credentials/:id", async (req, res) => {
  res.json(await removeCredential(req.userId, req.params.id));
});

export default router;
