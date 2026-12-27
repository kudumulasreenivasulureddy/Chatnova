import { db, uuid } from "../../../db.js";
import { logAiAction } from "./auditService.js";
import { notify } from "../../notifications/notificationService.js";

/**
 * Central confirmation gate (spec section 16). Every AI action that would mutate data
 * or send something on the user's behalf goes through here in two steps:
 *
 *   1. proposeAction(userId, type, payload, summary) — creates a "pending" record and
 *      returns it to the frontend, which shows a confirmation screen. NOTHING happens yet.
 *   2. confirmAction(userId, actionId) — only after the user explicitly taps Confirm —
 *      looks up the registered executor for that action `type` and actually runs it.
 *
 * Registering a new AI capability that mutates anything means adding an executor here,
 * NOT calling a service function directly from a route or from the AI's own logic —
 * that indirection is what makes "AI must never bypass confirmation" structurally true
 * rather than just a convention someone could forget to follow in one new route.
 */

const executors = new Map(); // type -> async (userId, payload, io) => result

export function registerExecutor(type, fn) {
  executors.set(type, fn);
}

export async function proposeAction(userId, type, payload, summary) {
  if (!executors.has(type)) throw new Error(`Unknown AI action type: ${type}`);

  await db.read();
  const action = {
    id: uuid(), userId, type, payload, summary,
    status: "pending", createdAt: Date.now(), resolvedAt: null,
  };
  db.data.aiPendingActions.push(action);
  await db.write();

  await logAiAction(userId, { action: `propose:${type}`, dataAccessed: summarizeDataAccess(type, payload), result: "awaiting_confirmation", confirmed: false });

  return action;
}

export async function confirmAction(io, userId, actionId) {
  await db.read();
  const action = db.data.aiPendingActions.find((a) => a.id === actionId);
  if (!action) throw new Error("Action not found");
  if (action.userId !== userId) throw new Error("Not authorized"); // IDOR guard
  if (action.status !== "pending") throw new Error(`Action already ${action.status}`);

  const executor = executors.get(action.type);
  let result;
  try {
    result = await executor(userId, action.payload, io);
    action.status = "confirmed";
  } catch (e) {
    action.status = "cancelled"; // executor failure — don't leave it stuck "pending"
    action.resolvedAt = Date.now();
    await db.write();
    await logAiAction(userId, { action: `confirm:${action.type}`, dataAccessed: summarizeDataAccess(action.type, action.payload), result: `error: ${e.message}`, confirmed: true });
    throw e;
  }

  action.resolvedAt = Date.now();
  await db.write();

  await logAiAction(userId, { action: `confirm:${action.type}`, dataAccessed: summarizeDataAccess(action.type, action.payload), result: "executed", confirmed: true });

  // Spec section 23: notify after confirmation, not before — and only if the user
  // hasn't disabled AI notifications (spec: "Allow users to disable AI notifications").
  const user = db.data.users.find((u) => u.id === userId);
  if (user?.aiPreferences?.notificationsEnabled !== false && ["create_reminder", "create_task", "create_event", "create_note"].includes(action.type)) {
    await notify(io, userId, {
      type: "ai:action_completed", title: "AI assistant",
      body: action.summary || `${action.type.replace("create_", "Created ")}`, data: { actionId: action.id },
    });
  }

  return { action, result };
}

export async function cancelAction(userId, actionId) {
  await db.read();
  const action = db.data.aiPendingActions.find((a) => a.id === actionId);
  if (!action) throw new Error("Action not found");
  if (action.userId !== userId) throw new Error("Not authorized");
  if (action.status !== "pending") throw new Error(`Action already ${action.status}`);

  action.status = "cancelled";
  action.resolvedAt = Date.now();
  await db.write();

  await logAiAction(userId, { action: `cancel:${action.type}`, dataAccessed: summarizeDataAccess(action.type, action.payload), result: "cancelled by user", confirmed: false });
  return action;
}

export async function listPendingActions(userId) {
  await db.read();
  return db.data.aiPendingActions
    .filter((a) => a.userId === userId && a.status === "pending")
    .sort((a, b) => b.createdAt - a.createdAt);
}

function summarizeDataAccess(type, payload) {
  const keys = Object.keys(payload || {});
  return `${type}(${keys.join(", ")})`;
}
