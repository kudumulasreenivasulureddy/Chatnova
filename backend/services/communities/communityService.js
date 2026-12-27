import { db, uuid } from "../../db.js";
import { communityRole } from "../../middleware/roles.js";
import { notify, notifyMany } from "../notifications/notificationService.js";

export async function createCommunity(io, ownerId, { name, description, photo, isPublic = true }) {
  if (!name?.trim()) throw new Error("Community name is required");
  await db.read();

  // Every community gets an announcement group automatically — matches the spec's
  // "Announcement group" as a first-class feature, not an afterthought.
  const announcementChat = {
    id: uuid(), type: "group", name: `${name.trim()} — Announcements`,
    members: [ownerId], createdAt: Date.now(),
    hiddenBy: [], isSecret: false, disappearing: { enabled: false, durationMs: null },
    isAnnouncementGroup: true,
  };
  db.data.chats.push(announcementChat);

  const community = {
    id: uuid(), name: name.trim(), description: description || "", photo: photo || null,
    ownerId, admins: [], members: [ownerId], bannedUserIds: [], joinRequests: [],
    groupChatIds: [], announcementChatId: announcementChat.id, mutedBy: [],
    isPublic: !!isPublic, createdAt: Date.now(),
  };
  db.data.communities.push(community);
  await db.write();
  return community;
}

export async function editCommunity(userId, communityId, updates) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  const role = communityRole(community, userId);
  if (role !== "owner" && role !== "admin") throw new Error("Not authorized");

  const { name, description, photo, isPublic } = updates;
  if (name !== undefined) community.name = name.trim();
  if (description !== undefined) community.description = description;
  if (photo !== undefined) community.photo = photo;
  if (isPublic !== undefined && role === "owner") community.isPublic = !!isPublic;
  await db.write();
  return community;
}

export async function deleteCommunity(userId, communityId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  if (community.ownerId !== userId) throw new Error("Only the owner can delete this community");

  db.data.communities = db.data.communities.filter((c) => c.id !== communityId);
  await db.write();
  return { ok: true };
}

export async function joinCommunity(io, userId, communityId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  if (community.bannedUserIds.includes(userId)) throw new Error("You've been banned from this community");
  if (community.members.includes(userId)) return community;

  if (community.isPublic) {
    community.members.push(userId);
    // Auto-add to the announcement group so joiners immediately get announcements.
    const announceChat = db.data.chats.find((c) => c.id === community.announcementChatId);
    if (announceChat && !announceChat.members.includes(userId)) announceChat.members.push(userId);
    await db.write();
    await notify(io, community.ownerId, {
      type: "community:member-joined", title: "New community member",
      body: `Someone joined ${community.name}`, data: { communityId },
    });
  } else {
    if (!community.joinRequests.includes(userId)) community.joinRequests.push(userId);
    await db.write();
    await notifyMany(io, [community.ownerId, ...community.admins], {
      type: "community:join-request", title: "Join request",
      body: `Someone requested to join ${community.name}`, data: { communityId },
    });
  }
  return community;
}

export async function approveJoinRequest(io, actingUserId, communityId, applicantId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  const role = communityRole(community, actingUserId);
  if (role !== "owner" && role !== "admin") throw new Error("Not authorized");

  community.joinRequests = community.joinRequests.filter((id) => id !== applicantId);
  if (!community.members.includes(applicantId)) community.members.push(applicantId);
  await db.write();
  await notify(io, applicantId, {
    type: "community:approved", title: "Request approved",
    body: `You're now a member of ${community.name}`, data: { communityId },
  });
  return community;
}

export async function leaveCommunity(userId, communityId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  if (community.ownerId === userId) throw new Error("Owner can't leave — delete or transfer ownership instead");

  community.members = community.members.filter((id) => id !== userId);
  community.admins = community.admins.filter((id) => id !== userId);
  await db.write();
  return { ok: true };
}

export async function inviteMembers(io, actingUserId, communityId, userIds) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  const role = communityRole(community, actingUserId);
  if (!role) throw new Error("Not authorized");

  const added = [];
  for (const uid of userIds) {
    if (community.bannedUserIds.includes(uid) || community.members.includes(uid)) continue;
    community.members.push(uid);
    added.push(uid);
  }
  await db.write();
  const inviter = db.data.users.find((u) => u.id === actingUserId);
  await notifyMany(io, added, {
    type: "community:invited", title: "Community invitation",
    body: `${inviter?.name || "Someone"} added you to ${community.name}`, data: { communityId },
  });
  return community;
}

/* ---------------- Admin controls ---------------- */

export async function setAdmin(userId, communityId, targetUserId, makeAdmin) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  if (community.ownerId !== userId) throw new Error("Only the owner can manage admins");
  if (!community.members.includes(targetUserId)) throw new Error("User is not a member");

  if (makeAdmin) { if (!community.admins.includes(targetUserId)) community.admins.push(targetUserId); }
  else community.admins = community.admins.filter((id) => id !== targetUserId);
  await db.write();
  return community;
}

export async function removeMember(userId, communityId, targetUserId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  const role = communityRole(community, userId);
  if (role !== "owner" && role !== "admin") throw new Error("Not authorized");
  if (targetUserId === community.ownerId) throw new Error("Can't remove the owner");

  community.members = community.members.filter((id) => id !== targetUserId);
  community.admins = community.admins.filter((id) => id !== targetUserId);
  await db.write();
  return community;
}

export async function banMember(userId, communityId, targetUserId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  const role = communityRole(community, userId);
  if (role !== "owner" && role !== "admin") throw new Error("Not authorized");
  if (targetUserId === community.ownerId) throw new Error("Can't ban the owner");

  community.members = community.members.filter((id) => id !== targetUserId);
  community.admins = community.admins.filter((id) => id !== targetUserId);
  if (!community.bannedUserIds.includes(targetUserId)) community.bannedUserIds.push(targetUserId);
  await db.write();
  return community;
}

export async function addGroupToCommunity(userId, communityId, chatId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  const chat = db.data.chats.find((c) => c.id === chatId);
  if (!community || !chat) throw new Error("Not found");
  const role = communityRole(community, userId);
  if (role !== "owner" && role !== "admin") throw new Error("Not authorized");
  if (!chat.members.includes(userId)) throw new Error("You must be a member of the group to add it");

  if (!community.groupChatIds.includes(chatId)) community.groupChatIds.push(chatId);
  await db.write();
  return community;
}

export async function toggleMute(userId, communityId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  if (community.mutedBy.includes(userId)) community.mutedBy = community.mutedBy.filter((id) => id !== userId);
  else community.mutedBy.push(userId);
  await db.write();
  return { muted: community.mutedBy.includes(userId) };
}

/* ---------------- Reads ---------------- */

export async function listMyCommunities(userId) {
  await db.read();
  return db.data.communities.filter((c) => c.members.includes(userId));
}

export async function getCommunityDetail(userId, communityId) {
  await db.read();
  const community = db.data.communities.find((c) => c.id === communityId);
  if (!community) throw new Error("Community not found");
  if (community.isPublic || community.members.includes(userId)) {
    const members = community.members.map((id) => db.data.users.find((u) => u.id === id)).filter(Boolean)
      .map((u) => ({ id: u.id, name: u.name, avatarColor: u.avatarColor, role: communityRole(community, u.id) }));
    const groups = community.groupChatIds.map((id) => db.data.chats.find((c) => c.id === id)).filter(Boolean)
      .map((c) => ({ id: c.id, name: c.name, memberCount: c.members.length }));
    return { ...community, members, groups, myRole: communityRole(community, userId) };
  }
  // Non-member preview of a public... actually private community — limited info only.
  return { id: community.id, name: community.name, description: community.description, photo: community.photo, isPublic: community.isPublic, memberCount: community.members.length, myRole: null };
}

export async function searchCommunities(query, { page = 1, limit = 20 } = {}) {
  await db.read();
  const q = query.toLowerCase().trim();
  const matches = db.data.communities.filter((c) => c.isPublic && (c.name.toLowerCase().includes(q) || c.description?.toLowerCase().includes(q)));
  const start = (page - 1) * limit;
  return {
    results: matches.slice(start, start + limit).map((c) => ({ id: c.id, name: c.name, description: c.description, photo: c.photo, memberCount: c.members.length })),
    total: matches.length, page, limit,
  };
}
