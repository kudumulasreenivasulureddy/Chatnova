import { db, uuid, withDbLock } from "../../db.js";

export async function blockUser(blockerId, blockedId) {
  if (blockerId === blockedId) throw new Error("Cannot block yourself");
  return withDbLock(async () => {
    await db.read();
    db.data.blocks ||= [];
    const exists = db.data.blocks.find((b) => b.blockerId === blockerId && b.blockedId === blockedId);
    if (exists) return exists;

    const block = { id: uuid(), blockerId, blockedId, createdAt: Date.now() };
    db.data.blocks.push(block);
    await db.write();
    return block;
  });
}

export async function unblockUser(blockerId, blockedId) {
  return withDbLock(async () => {
    await db.read();
    db.data.blocks ||= [];
    db.data.blocks = db.data.blocks.filter((b) => !(b.blockerId === blockerId && b.blockedId === blockedId));
    await db.write();
    return { ok: true };
  });
}

export async function listBlocked(blockerId) {
  await db.read();
  db.data.blocks ||= [];
  const blockedIds = db.data.blocks.filter((b) => b.blockerId === blockerId).map((b) => b.blockedId);
  return db.data.users.filter((u) => blockedIds.includes(u.id)).map(({ id, name, avatarColor, avatarUrl }) => ({ id, name, avatarColor, avatarUrl: avatarUrl || null }));
}

// Server-side enforcement helper — checked before message send, call invite, and group-add.
// Blocks are directional: if EITHER user has blocked the other, the action is denied,
// so a blocked user can't just re-add themselves via a group or new chat.
export async function isBlockedEitherWay(userIdA, userIdB) {
  await db.read();
  db.data.blocks ||= [];
  return db.data.blocks.some(
    (b) => (b.blockerId === userIdA && b.blockedId === userIdB) || (b.blockerId === userIdB && b.blockedId === userIdA)
  );
}
