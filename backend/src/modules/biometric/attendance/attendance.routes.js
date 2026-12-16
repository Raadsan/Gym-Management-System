import { Router } from "express";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { validate } from "../../../middleware/validate.js";
import { requireMenuAccess } from "../device-management/requireDeviceAccess.js";
import * as controller from "./attendance.controller.js";
import { ensureAttendanceMenu } from "./ensureAttendanceMenu.js";
import { ensureAttendanceReportsMenu } from "./ensureAttendanceReportsMenu.js";
import {
  dailyReportSchema,
  dailySchema,
  exportReportSchema,
  listScansSchema,
  monthlyReportSchema,
  scanIdSchema,
  statsSchema,
  syncSchema,
  weeklyReportSchema,
} from "./attendance.validation.js";

const MENU = "/dashboard/biometric/attendance";
const router = Router();

void ensureAttendanceMenu().catch((error) => {
  console.error("Failed to ensure Attendance menu:", error.message);
});
void ensureAttendanceReportsMenu().catch((error) => {
  console.error("Failed to ensure Attendance Reports menu:", error.message);
});

router.get("/attendance/reports/daily", requireMenuAccess(MENU, "view"), validate(dailyReportSchema), asyncHandler(controller.dailyReport));
router.get("/attendance/reports/weekly", requireMenuAccess(MENU, "view"), validate(weeklyReportSchema), asyncHandler(controller.weeklyReport));
router.get("/attendance/reports/monthly", requireMenuAccess(MENU, "view"), validate(monthlyReportSchema), asyncHandler(controller.monthlyReport));
router.get("/attendance/reports/export", requireMenuAccess(MENU, "view"), validate(exportReportSchema), asyncHandler(controller.exportReport));
router.get("/attendance/statistics", requireMenuAccess(MENU, "view"), validate(statsSchema), asyncHandler(controller.statistics));
router.get("/attendance/daily", requireMenuAccess(MENU, "view"), validate(dailySchema), asyncHandler(controller.daily));
router.get("/attendance/sync-status", requireMenuAccess(MENU, "view"), asyncHandler(controller.syncStatus));
router.post("/attendance/sync", requireMenuAccess(MENU, "create"), validate(syncSchema), asyncHandler(controller.sync));
router.post("/attendance/:id/reprocess", requireMenuAccess(MENU, "update"), validate(scanIdSchema), asyncHandler(controller.reprocess));
router.get("/attendance", requireMenuAccess(MENU, "view"), validate(listScansSchema), asyncHandler(controller.listScans));
router.get("/attendance/:id", requireMenuAccess(MENU, "view"), validate(scanIdSchema), asyncHandler(controller.scan));

export default router;
