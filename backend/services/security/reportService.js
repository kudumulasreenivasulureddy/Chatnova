import { db, uuid } from "../../db.js";

// V8 fulfills the TODO that used to be here: admin listing + resolve/reject actions
// are now implemented below (see services/admin/moderationService.js for the
// admin-route wrapper that adds audit logging on top of these).

export async function createReport(reporterId, { targetType, targetId, reason }) {
  if (!["user", "message", "group", "channel", "business"].includes(targetType)) throw new Error("Invalid targetType");
  if (!targetId) throw new Error("targetId is required");

  await db.read();
  db.data.reports ||= [];
  const report = {
    id: uuid(), reporterId, targetType, targetId,
    reason: reason || "Not specified", status: "open",
    createdAt: Date.now(), resolvedAt: null, resolvedBy: null, resolution: null,
  };
  db.data.reports.push(report);
  await db.write();
  return report;
}

export async function listMyReports(reporterId) {
  await db.read();
  db.data.reports ||= [];
  return db.data.reports.filter((r) => r.reporterId === reporterId).sort((a, b) => b.createdAt - a.createdAt);
}

export async function listAllReports({ status, targetType, page = 1, limit = 20 } = {}) {
  await db.read();
  db.data.reports ||= [];
  let items = db.data.reports;
  if (status) items = items.filter((r) => r.status === status);
  if (targetType) items = items.filter((r) => r.targetType === targetType);
  items = items.sort((a, b) => b.createdAt - a.createdAt);
  const start = (page - 1) * limit;
  return { results: items.slice(start, start + limit), total: items.length };
}

export async function resolveReport(reportId, adminUserId, resolution) {
  await db.read();
  const report = db.data.reports.find((r) => r.id === reportId);
  if (!report) throw new Error("Report not found");
  report.status = "resolved";
  report.resolvedAt = Date.now();
  report.resolvedBy = adminUserId;
  report.resolution = resolution || "Resolved";
  await db.write();
  return report;
}

export async function rejectReport(reportId, adminUserId, resolution) {
  await db.read();
  const report = db.data.reports.find((r) => r.id === reportId);
  if (!report) throw new Error("Report not found");
  report.status = "rejected";
  report.resolvedAt = Date.now();
  report.resolvedBy = adminUserId;
  report.resolution = resolution || "Rejected — no action needed";
  await db.write();
  return report;
}
