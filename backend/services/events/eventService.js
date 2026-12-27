import { db, uuid } from "../../db.js";
import { notify, notifyMany } from "../notifications/notificationService.js";

function expandInvitees(inviteeUserIds = [], inviteeChatIds = []) {
  const ids = new Set(inviteeUserIds);
  for (const chatId of inviteeChatIds) {
    const chat = db.data.chats.find((c) => c.id === chatId);
    chat?.members.forEach((m) => ids.add(m));
  }
  return Array.from(ids);
}

export async function createEvent(io, creatorId, payload) {
  const { title, description, date, startTime, endTime, location, isOnline, inviteeUserIds = [], inviteeChatIds = [] } = payload;
  if (!title?.trim()) throw new Error("Event title is required");
  if (!date) throw new Error("Event date is required");

  await db.read();
  const event = {
    id: uuid(), creatorId, title: title.trim(), description: description || "",
    date, startTime: startTime || null, endTime: endTime || null,
    location: location || "", isOnline: !!isOnline,
    inviteeUserIds, inviteeChatIds,
    rsvps: { [creatorId]: "accept" },
    remindersSentAt: [], createdAt: Date.now(),
  };
  db.data.events.push(event);
  await db.write();

  const invitees = expandInvitees(inviteeUserIds, inviteeChatIds).filter((id) => id !== creatorId);
  const creator = db.data.users.find((u) => u.id === creatorId);
  await notifyMany(io, invitees, {
    type: "event:invited", title: "Event invitation",
    body: `${creator?.name || "Someone"} invited you to "${event.title}"`, data: { eventId: event.id },
  });

  return event;
}

export async function editEvent(userId, eventId, updates) {
  await db.read();
  const event = db.data.events.find((e) => e.id === eventId);
  if (!event) throw new Error("Event not found");
  if (event.creatorId !== userId) throw new Error("Only the creator can edit this event");

  const fields = ["title", "description", "date", "startTime", "endTime", "location", "isOnline"];
  for (const f of fields) if (updates[f] !== undefined) event[f] = updates[f];
  await db.write();
  return event;
}

export async function deleteEvent(userId, eventId) {
  await db.read();
  const event = db.data.events.find((e) => e.id === eventId);
  if (!event) throw new Error("Event not found");
  if (event.creatorId !== userId) throw new Error("Only the creator can delete this event");

  db.data.events = db.data.events.filter((e) => e.id !== eventId);
  await db.write();
  return { ok: true };
}

export async function respondToEvent(userId, eventId, response) {
  if (!["accept", "maybe", "decline"].includes(response)) throw new Error("Invalid response");
  await db.read();
  const event = db.data.events.find((e) => e.id === eventId);
  if (!event) throw new Error("Event not found");

  const invited = expandInvitees(event.inviteeUserIds, event.inviteeChatIds).includes(userId) || event.creatorId === userId;
  if (!invited) throw new Error("You aren't invited to this event");

  event.rsvps[userId] = response;
  await db.write();
  return event;
}

export async function listMyEvents(userId) {
  await db.read();
  return db.data.events
    .filter((e) => e.creatorId === userId || expandInvitees(e.inviteeUserIds, e.inviteeChatIds).includes(userId))
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map((e) => ({ ...e, myResponse: e.rsvps[userId] || null }));
}

export async function getEventDetail(userId, eventId) {
  await db.read();
  const event = db.data.events.find((e) => e.id === eventId);
  if (!event) throw new Error("Event not found");

  const invitees = expandInvitees(event.inviteeUserIds, event.inviteeChatIds);
  if (event.creatorId !== userId && !invitees.includes(userId)) throw new Error("Not authorized");

  const attendees = invitees.map((id) => {
    const u = db.data.users.find((x) => x.id === id);
    return u ? { id: u.id, name: u.name, avatarColor: u.avatarColor, response: event.rsvps[id] || "pending" } : null;
  }).filter(Boolean);

  return { ...event, attendees };
}

// Called on an interval from server.js — sends a reminder notification ~30 minutes
// before an event starts, once per event (tracked via remindersSentAt).
export async function sendDueReminders(io) {
  await db.read();
  const now = Date.now();
  const upcoming = db.data.events.filter((e) => {
    if (e.remindersSentAt?.length) return false; // already reminded
    const eventTime = new Date(`${e.date}T${e.startTime || "09:00"}`).getTime();
    return eventTime - now > 0 && eventTime - now <= 30 * 60 * 1000;
  });

  for (const event of upcoming) {
    const invitees = expandInvitees(event.inviteeUserIds, event.inviteeChatIds);
    await notifyMany(io, invitees, {
      type: "event:reminder", title: "Event starting soon",
      body: `"${event.title}" starts in 30 minutes`, data: { eventId: event.id },
    });
    event.remindersSentAt.push(now);
  }
  if (upcoming.length) await db.write();
}
