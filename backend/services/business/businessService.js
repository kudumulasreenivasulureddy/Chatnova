import { db, uuid } from "../../db.js";

export async function createBusiness(userId, payload) {
  const { name, category, description, logo, address, location, phone, email, website, workingHours } = payload;
  if (!name?.trim()) throw new Error("Business name is required");
  await db.read();

  // "Convert account to business account" — one business per user in this model,
  // matching the spec's phrasing (a personal account BECOMES a business account).
  const existing = db.data.businesses.find((b) => b.ownerId === userId);
  if (existing) throw new Error("You already have a business account");

  const business = {
    id: uuid(), ownerId: userId, staffIds: [],
    name: name.trim(), category: category || "", description: description || "", logo: logo || null,
    address: address || "", location: location || null, phone: phone || "", email: email || "", website: website || "",
    workingHours: workingHours || {}, closedToday: false,
    verification: { status: "none", requestedAt: null, reviewedAt: null, note: "" },
    createdAt: Date.now(),
  };
  db.data.businesses.push(business);
  await db.write();
  return business;
}

export async function editBusiness(userId, businessId, updates) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  if (business.ownerId !== userId) throw new Error("Only the owner can edit business details");

  const fields = ["name", "category", "description", "logo", "address", "location", "phone", "email", "website", "workingHours", "closedToday"];
  for (const f of fields) if (updates[f] !== undefined) business[f] = updates[f];
  await db.write();
  return business;
}

export async function deleteBusiness(userId, businessId) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  if (business.ownerId !== userId) throw new Error("Only the owner can delete this business");

  db.data.businesses = db.data.businesses.filter((b) => b.id !== businessId);
  db.data.products = db.data.products.filter((p) => p.businessId !== businessId);
  await db.write();
  return { ok: true };
}

export async function addStaff(userId, businessId, staffUserId) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  if (business.ownerId !== userId) throw new Error("Only the owner can manage staff");
  if (!business.staffIds.includes(staffUserId)) business.staffIds.push(staffUserId);
  await db.write();
  return business;
}

export async function removeStaff(userId, businessId, staffUserId) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  if (business.ownerId !== userId) throw new Error("Only the owner can manage staff");
  business.staffIds = business.staffIds.filter((id) => id !== staffUserId);
  await db.write();
  return business;
}

export async function getBusiness(businessId) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  return business;
}

export async function getMyBusiness(userId) {
  await db.read();
  return db.data.businesses.find((b) => b.ownerId === userId || b.staffIds.includes(userId)) || null;
}

export async function searchBusinesses(query, { page = 1, limit = 20 } = {}) {
  await db.read();
  const q = query.toLowerCase().trim();
  const matches = db.data.businesses.filter(
    (b) => b.name.toLowerCase().includes(q) || b.category?.toLowerCase().includes(q) || b.description?.toLowerCase().includes(q)
  );
  const start = (page - 1) * limit;
  return {
    results: matches.slice(start, start + limit).map((b) => ({
      id: b.id, name: b.name, category: b.category, logo: b.logo,
      verified: b.verification.status === "approved",
    })),
    total: matches.length, page, limit,
  };
}

/* ---------------- Verification (real architecture, no fake approval) ---------------- */
// TODO(you): "Verified" badges on real platforms (Meta Business Verification, Google
// Business Profile verification, etc.) require submitting real business documents to
// that external provider and waiting for THEIR review — that cannot be automated or
// faked here. What this app provides is the complete internal workflow (request ->
// pending -> admin review -> approved/rejected) so that once you've done the external
// verification, you (as the app operator) can mark the business as approved. Wire an
// actual admin review UI / your own manual process into `reviewVerification` below.

export async function requestVerification(userId, businessId) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  if (business.ownerId !== userId) throw new Error("Only the owner can request verification");
  if (business.verification.status === "pending") throw new Error("Verification already pending");

  business.verification = { status: "pending", requestedAt: Date.now(), reviewedAt: null, note: "" };
  await db.write();
  return business.verification;
}

// TODO(you): gate this behind a real admin-only check once you have an admin role/user
// list — currently any authenticated caller could call this route if you don't add
// that check at the route level (see routes/business/index.js TODO comment there).
export async function reviewVerification(businessId, decision, note) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  if (!["approved", "rejected"].includes(decision)) throw new Error("Invalid decision");

  business.verification = { status: decision, requestedAt: business.verification.requestedAt, reviewedAt: Date.now(), note: note || "" };
  await db.write();
  return business.verification;
}
