import { Router } from "express";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { validate } from "../../../middleware/validate.js";
import { requireMenuAccess } from "../device-management/requireDeviceAccess.js";
import * as controller from "./trainer-biometric.controller.js";
import {
  availableTrainerDevicesSchema,
  startTrainerEnrollmentSchema,
  trainerEnrollmentSessionSchema,
  trainerEnrollmentStatusSchema,
} from "./trainer-biometric.validation.js";

const MENU = "/dashboard/trainers";
const router = Router();

router.get(
  "/trainer-biometric/available-devices",
  requireMenuAccess(MENU, "view"),
  validate(availableTrainerDevicesSchema),
  asyncHandler(controller.availableDevices)
);
router.get(
  "/trainer-enrollment/trainer/:trainerId",
  requireMenuAccess(MENU, "view"),
  validate(trainerEnrollmentStatusSchema),
  asyncHandler(controller.trainerStatus)
);
router.post(
  "/trainer-enrollment",
  requireMenuAccess(MENU, "create"),
  validate(startTrainerEnrollmentSchema),
  asyncHandler(controller.startEnrollment)
);
router.get(
  "/trainer-enrollment/:sessionId",
  requireMenuAccess(MENU, "view"),
  validate(trainerEnrollmentSessionSchema),
  asyncHandler(controller.enrollmentStatus)
);
router.post(
  "/trainer-enrollment/:sessionId/cancel",
  requireMenuAccess(MENU, "create"),
  validate(trainerEnrollmentSessionSchema),
  asyncHandler(controller.cancelEnrollment)
);

export default router;
