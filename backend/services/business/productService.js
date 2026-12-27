import { db, uuid } from "../../db.js";
import { businessStaffRole } from "../../middleware/roles.js";

async function assertStaffOrOwner(business, userId) {
  const role = await businessStaffRole(business, userId);
  if (!role) throw new Error("Not authorized for this business");
  return role;
}

export async function addProduct(userId, businessId, payload) {
  await db.read();
  const business = db.data.businesses.find((b) => b.id === businessId);
  if (!business) throw new Error("Business not found");
  await assertStaffOrOwner(business, userId);

  const { name, description, price, discount, category, image, available = true } = payload;
  if (!name?.trim()) throw new Error("Product name is required");

  const product = {
    id: uuid(), businessId, name: name.trim(), description: description || "",
    price: Number(price) || 0, discount: Number(discount) || 0, category: category || "",
    image: image || null, available: !!available, createdAt: Date.now(),
  };
  db.data.products.push(product);
  await db.write();
  return product;
}

export async function editProduct(userId, productId, updates) {
  await db.read();
  const product = db.data.products.find((p) => p.id === productId);
  if (!product) throw new Error("Product not found");
  const business = db.data.businesses.find((b) => b.id === product.businessId);
  await assertStaffOrOwner(business, userId);

  const fields = ["name", "description", "price", "discount", "category", "image", "available"];
  for (const f of fields) if (updates[f] !== undefined) product[f] = updates[f];
  await db.write();
  return product;
}

export async function deleteProduct(userId, productId) {
  await db.read();
  const product = db.data.products.find((p) => p.id === productId);
  if (!product) throw new Error("Product not found");
  const business = db.data.businesses.find((b) => b.id === product.businessId);
  await assertStaffOrOwner(business, userId);

  db.data.products = db.data.products.filter((p) => p.id !== productId);
  await db.write();
  return { ok: true };
}

export async function listProducts(businessId, { page = 1, limit = 30 } = {}) {
  await db.read();
  const products = db.data.products.filter((p) => p.businessId === businessId).sort((a, b) => b.createdAt - a.createdAt);
  const start = (page - 1) * limit;
  return { products: products.slice(start, start + limit), total: products.length, page, limit };
}

export async function searchProducts(query, { page = 1, limit = 20 } = {}) {
  await db.read();
  const q = query.toLowerCase().trim();
  const matches = db.data.products.filter(
    (p) => p.available && (p.name.toLowerCase().includes(q) || p.category?.toLowerCase().includes(q) || p.description?.toLowerCase().includes(q))
  );
  const start = (page - 1) * limit;
  return { results: matches.slice(start, start + limit), total: matches.length, page, limit };
}

export async function getProduct(productId) {
  await db.read();
  const product = db.data.products.find((p) => p.id === productId);
  if (!product) throw new Error("Product not found");
  return product;
}
