import { listAllReports, resolveReport, rejectReport } from "../security/reportService.js";
import { logAdminAction } from "./adminAuditService.js";

export async function listReportsForAdmin(filters) {
  return listAllReports(filters);
}

export async function adminResolveReport(adminUserId, reportId, resolution) {
  const report = await resolveReport(reportId, adminUserId, resolution);
  await logAdminAction(adminUserId, { action: "moderation.resolve", target: reportId, detail: resolution });
  return report;
}

export async function adminRejectReport(adminUserId, reportId, resolution) {
  const report = await rejectReport(reportId, adminUserId, resolution);
  await logAdminAction(adminUserId, { action: "moderation.reject", target: reportId, detail: resolution });
  return report;
}
