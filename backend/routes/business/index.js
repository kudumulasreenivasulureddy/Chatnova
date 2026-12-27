import { Router } from "express";
import { db, uuid } from "../../db.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireBusinessOwner, requireBusinessStaff } from "../../middleware/roles.js";
import { requirePlatformAdmin } from "../../middleware/requireAdmin.js";
import {
  createBusiness, editBusiness, deleteBusiness, addStaff, removeStaff,
  getBusiness, getMyBusiness, searchBusinesses, requestVerification, reviewVerification,
} from "../../services/business/businessService.js";
import {
  addProduct, editProduct, deleteProduct, listProducts, searchProducts, getProduct,
} from "../../services/business/productService.js";
import {
  getOrCreateCustomer, getOrCreateConversation, updateCustomer, setConversationStatus,
  assignConversation, listConversations, searchCustomers,
} from "../../services/business/customerService.js";
import {
  suggestReply, answerFAQ, summarizeConversation, classifyBusinessMessage, makeProfessional,
} from "../../services/business/aiBusinessService.js";
import { translateText } from "../../services/ai/translationService.js";

const router = Router();
router.use(requireAuth);

/* ---------------- Profile ---------------- */

router.get("/search", async (req, res) => res.json(await searchBusinesses(req.query.q || "", { page: Number(req.query.page) || 1 })));
router.get("/mine", async (req, res) => res.json(await getMyBusiness(req.userId)));

router.post("/", async (req, res) => {
  try { res.status(201).json(await createBusiness(req.userId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:id", async (req, res) => {
  try { res.json(await getBusiness(req.params.id)); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

router.patch("/:id", requireBusinessOwner(), async (req, res) => {
  try { res.json(await editBusiness(req.userId, req.params.id, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.delete("/:id", requireBusinessOwner(), async (req, res) => {
  try { res.json(await deleteBusiness(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/:id/staff", requireBusinessOwner(), async (req, res) => {
  try { res.json(await addStaff(req.userId, req.params.id, req.body.userId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.delete("/:id/staff/:staffId", requireBusinessOwner(), async (req, res) => {
  try { res.json(await removeStaff(req.userId, req.params.id, req.params.staffId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

/* ---------------- Verification ---------------- */

router.post("/:id/verification/request", requireBusinessOwner(), async (req, res) => {
  try { res.json(await requestVerification(req.userId, req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// V5 fix: now gated behind requirePlatformAdmin (see middleware/requireAdmin.js) instead
// of being open to any authenticated user. Set ADMIN_PHONE_NUMBERS in backend/.env.
router.post("/:id/verification/review", requirePlatformAdmin(), async (req, res) => {
  try { res.json(await reviewVerification(req.params.id, req.body.decision, req.body.note)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

/* ---------------- Catalog ---------------- */

router.get("/products/search", async (req, res) => res.json(await searchProducts(req.query.q || "", { page: Number(req.query.page) || 1 })));
router.get("/:id/products", async (req, res) => res.json(await listProducts(req.params.id, { page: Number(req.query.page) || 1 })));
router.get("/products/detail/:productId", async (req, res) => {
  try { res.json(await getProduct(req.params.productId)); }
  catch (e) { res.status(404).json({ error: e.message }); }
});

router.post("/:id/products", requireBusinessStaff(), async (req, res) => {
  try { res.status(201).json(await addProduct(req.userId, req.params.id, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.patch("/products/:productId", async (req, res) => {
  try { res.json(await editProduct(req.userId, req.params.productId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.delete("/products/:productId", async (req, res) => {
  try { res.json(await deleteProduct(req.userId, req.params.productId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

/* ---------------- Customer Chat ----------------
   Reuses the EXISTING chat system (routes/chats.js) for the actual messaging — a
   business conversation IS a personal chat between the business owner and the
   customer, with `customers`/`conversations` records layered on top for labels,
   notes, and status. Avoids duplicating the chat API. */

// POST /api/business/:id/chat/start — the CALLER is the customer; gets/creates the
// underlying chat + customer + conversation records ("Contact business" button).
router.post("/:id/chat/start", async (req, res) => {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === req.params.id);
  if (!business) return res.status(404).json({ error: "Business not found" });

  const customerUserId = req.userId;
  let chat = db.data.chats.find(
    (c) => c.type === "personal" && c.members.includes(business.ownerId) && c.members.includes(customerUserId)
  );
  if (!chat) {
    chat = { id: uuid(), type: "personal", members: [business.ownerId, customerUserId], createdAt: Date.now(), hiddenBy: [], isSecret: false, disappearing: { enabled: false, durationMs: null } };
    db.data.chats.push(chat);
    await db.write();
  }

  await getOrCreateCustomer(business.id, customerUserId);
  const convo = await getOrCreateConversation(business.id, customerUserId, chat.id);
  res.json({ chatId: chat.id, conversation: convo });
});

router.get("/:id/conversations", requireBusinessStaff(), async (req, res) => {
  try { res.json(await listConversations(req.userId, req.params.id, { status: req.query.status })); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.get("/:id/customers/search", requireBusinessStaff(), async (req, res) => {
  try { res.json(await searchCustomers(req.userId, req.params.id, req.query.q)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.patch("/:id/customers/:customerUserId", requireBusinessStaff(), async (req, res) => {
  try { res.json(await updateCustomer(req.userId, req.params.id, req.params.customerUserId, req.body)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.patch("/:id/conversations/:conversationId/status", requireBusinessStaff(), async (req, res) => {
  try { res.json(await setConversationStatus(req.userId, req.params.id, req.params.conversationId, req.body.status)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

router.patch("/:id/conversations/:conversationId/assign", requireBusinessStaff(), async (req, res) => {
  try { res.json(await assignConversation(req.userId, req.params.id, req.params.conversationId, req.body.staffUserId)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

/* ---------------- AI Business Assistant (reuses V3 AI provider) ---------------- */

router.post("/:id/ai/suggest-reply", requireBusinessStaff(), async (req, res) => {
  try { res.json(await suggestReply(req.params.id, req.body.customerMessage || "")); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.post("/:id/ai/faq", async (req, res) => {
  try { res.json(await answerFAQ(req.params.id, req.body.question || "")); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.post("/:id/ai/summarize-conversation", requireBusinessStaff(), async (req, res) => {
  try { res.json(await summarizeConversation(req.params.id, req.body.messages || [])); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.post("/ai/classify", async (req, res) => {
  res.json(await classifyBusinessMessage(req.body.text || ""));
});
router.post("/ai/professional-reply", async (req, res) => {
  res.json(await makeProfessional(req.body.text || ""));
});
router.post("/ai/translate", async (req, res) => {
  try { res.json(await translateText(req.body.text || "", req.body.targetLang || "English")); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default router;
