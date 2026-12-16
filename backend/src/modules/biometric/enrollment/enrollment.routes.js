import { Router } from "express";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { validate } from "../../../middleware/validate.js";
import { requireMenuAccess } from "../device-management/requireDeviceAccess.js";
import * as controller from "./enrollment.controller.js";
import {
  enrollmentSessionSchema,
  memberEnrollmentSchema,
  startEnrollmentSchema,
} from "./enrollment.validation.js";

const MENU = "/dashboard/biometric/member-biometric";
const router = Router();

router.get(
  "/enrollment/member/:memberId",
  requireMenuAccess(MENU, "view"),
  validate(memberEnrollmentSchema),
  asyncHandler(controller.memberStatus)
);
router.get(
  "/enrollment/:sessionId",
  requireMenuAccess(MENU, "view"),
  validate(enrollmentSessionSchema),
  asyncHandler(controller.status)
);
router.post(
  "/enrollment/:sessionId/cancel",
  requireMenuAccess(MENU, "create"),
  validate(enrollmentSessionSchema),
  asyncHandler(controller.cancel)
);
router.post(
  "/enrollment",
  requireMenuAccess(MENU, "create"),
  validate(startEnrollmentSchema),
  asyncHandler(controller.start)
);

export default router;
