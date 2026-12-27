import { db, uuid } from "../../db.js";
import { businessStaffRole } from "../../middleware/roles.js";

async function assertStaffOrOwner(businessId, userId) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  const role = await businessStaffRole(business, userId);
  if (!role) throw new Error("Not authorized for this business");
  return business;
}

// A "customer" record + "conversation" are created lazily the first time a business
// and a user message each other (see routes/business/index.js's chat-start endpoint,
// which reuses the EXISTING personal-chat system rather than building a parallel one —
// per the "do not duplicate existing APIs" rule).

export async function getOrCreateCustomer(businessId, customerUserId) {
  await db.read();
  let customer = db.data.customers.find((c) => c.businessId === businessId && c.userId === customerUserId);
  if (!customer) {
    customer = { id: uuid(), businessId, userId: customerUserId, label: "new", notes: "", createdAt: Date.now() };
    db.data.customers.push(customer);
    await db.write();
  }
  return customer;
}

export async function getOrCreateConversation(businessId, customerUserId, chatId) {
  await db.read();
  let convo = db.data.conversations.find((c) => c.businessId === businessId && c.customerUserId === customerUserId);
  if (!convo) {
    convo = { id: uuid(), businessId, customerUserId, chatId, status: "open", assignedStaffId: null, createdAt: Date.now(), updatedAt: Date.now() };
    db.data.conversations.push(convo);
    await db.write();
  }
  return convo;
}

export async function updateCustomer(userId, businessId, customerUserId, updates) {
  await assertStaffOrOwner(businessId, userId);
  await db.read();
  const customer = db.data.customers.find((c) => c.businessId === businessId && c.userId === customerUserId);
  if (!customer) throw new Error("Customer not found");

  if (updates.label !== undefined && ["new", "existing"].includes(updates.label)) customer.label = updates.label;
  if (updates.notes !== undefined) customer.notes = updates.notes;
  await db.write();
  return customer;
}

export async function setConversationStatus(userId, businessId, conversationId, status) {
  await assertStaffOrOwner(businessId, userId);
  if (!["open", "pending", "resolved"].includes(status)) throw new Error("Invalid status");
  await db.read();
  const convo = db.data.conversations.find((c) => c.id === conversationId && c.businessId === businessId);
  if (!convo) throw new Error("Conversation not found");
  convo.status = status; convo.updatedAt = Date.now();
  await db.write();
  return convo;
}

export async function assignConversation(userId, businessId, conversationId, staffUserId) {
  const business = await assertStaffOrOwner(businessId, userId);
  if (staffUserId && staffUserId !== business.ownerId && !business.staffIds.includes(staffUserId)) {
    throw new Error("Target user is not staff on this business");
  }
  await db.read();
  const convo = db.data.conversations.find((c) => c.id === conversationId && c.businessId === businessId);
  if (!convo) throw new Error("Conversation not found");
  convo.assignedStaffId = staffUserId || null; convo.updatedAt = Date.now();
  await db.write();
  return convo;
}

export async function listConversations(userId, businessId, { status } = {}) {
  await assertStaffOrOwner(businessId, userId);
  await db.read();
  let list = db.data.conversations.filter((c) => c.businessId === businessId);
  if (status) list = list.filter((c) => c.status === status);
  return list
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((c) => {
      const customer = db.data.customers.find((x) => x.businessId === businessId && x.userId === c.customerUserId);
      const user = db.data.users.find((u) => u.id === c.customerUserId);
      return { ...c, customer, customerName: user?.name || "Unknown" };
    });
}

export async function searchCustomers(userId, businessId, query) {
  await assertStaffOrOwner(businessId, userId);
  await db.read();
  const q = (query || "").toLowerCase().trim();
  const customers = db.data.customers.filter((c) => c.businessId === businessId);
  const withNames = customers.map((c) => ({ ...c, name: db.data.users.find((u) => u.id === c.userId)?.name || "Unknown" }));
  if (!q) return withNames;
  return withNames.filter((c) => c.name.toLowerCase().includes(q) || c.notes?.toLowerCase().includes(q));
}
