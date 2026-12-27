import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { publishPublicKey, getChatPublicKeys } from "../../services/security/secretChatKeyService.js";

const router = Router();
router.use(requireAuth);

// POST /api/security/secret-keys/:chatId  { publicKeyJwk }
// Called once when a user first opens a Secret Chat on a device (or generates a new
// keypair). The private key NEVER leaves the browser — only the public key is sent here.
router.post("/:chatId", async (req, res) => {
  try {
    res.json(await publishPublicKey(req.userId, req.params.chatId, req.body.publicKeyJwk));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/security/secret-keys/:chatId — public keys of every member who has published one
router.get("/:chatId", async (req, res) => {
  try {
    res.json(await getChatPublicKeys(req.userId, req.params.chatId));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
