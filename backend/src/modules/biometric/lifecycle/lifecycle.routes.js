import { Router } from "express";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { requireMenuAccess } from "../device-management/requireDeviceAccess.js";
import * as controller from "./lifecycle.controller.js";

// Reuse existing devices menu permission — no new frontend menu/page.
const MENU = "/dashboard/biometric/devices";
const router = Router();

router.get(
  "/lifecycle/monitoring",
  requireMenuAccess(MENU, "view"),
  asyncHandler(controller.getMonitoring)
);

router.get(
  "/lifecycle/history/:memberBiometricId",
  requireMenuAccess(MENU, "view"),
  asyncHandler(controller.getHistory)
);

router.post(
  "/lifecycle/jobs/:id/requeue",
  requireMenuAccess(MENU, "update"),
  asyncHandler(controller.requeueJob)
);

export default router;
