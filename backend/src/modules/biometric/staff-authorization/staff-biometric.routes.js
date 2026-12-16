import { Router } from "express";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { validate } from "../../../middleware/validate.js";
import {
  requireAnyMenuAccess,
  requireMenuAccess,
} from "../device-management/requireDeviceAccess.js";
import { ensureStaffBiometricMenu, STAFF_BIOMETRIC_MENU_URL } from "./ensureStaffBiometricMenu.js";
import * as controller from "./staff-biometric.controller.js";
import {
  availableStaffDevicesSchema,
  availableStaffSchema,
  changeStaffRegistrationStatusSchema,
  listStaffRegistrationsSchema,
  staffEnrollmentSessionSchema,
  staffRegistrationIdSchema,
  startStaffEnrollmentSchema,
} from "./staff-biometric.validation.js";

const MENU = STAFF_BIOMETRIC_MENU_URL;
/** Like trainers (`/dashboard/trainers`): enroll from Users page uses Users menu. */
const USERS_MENU = "/dashboard/users";
const ENROLL_MENUS = [USERS_MENU, STAFF_BIOMETRIC_MENU_URL];
const router = Router();

void ensureStaffBiometricMenu().catch((error) => {
  console.error("Failed to ensure Staff Biometric menu:", error.message);
});

router.get(
  "/staff-biometric/stats",
  requireMenuAccess(MENU, "view"),
  asyncHandler(controller.stats)
);
router.get(
  "/staff-biometric/available-staff",
  requireMenuAccess(MENU, "view"),
  validate(availableStaffSchema),
  asyncHandler(controller.availableStaff)
);
router.get(
  "/staff-biometric/available-devices",
  requireAnyMenuAccess(ENROLL_MENUS, "view"),
  validate(availableStaffDevicesSchema),
  asyncHandler(controller.availableDevices)
);
router.get(
  "/staff-biometric",
  requireMenuAccess(MENU, "view"),
  validate(listStaffRegistrationsSchema),
  asyncHandler(controller.listRegistrations)
);
router.get(
  "/staff-biometric/:id",
  requireMenuAccess(MENU, "view"),
  validate(staffRegistrationIdSchema),
  asyncHandler(controller.getRegistration)
);
router.patch(
  "/staff-biometric/:id/status",
  requireAnyMenuAccess(ENROLL_MENUS, "update"),
  validate(changeStaffRegistrationStatusSchema),
  asyncHandler(controller.changeStatus)
);

router.post(
  "/staff-enrollment",
  requireAnyMenuAccess(ENROLL_MENUS, "create"),
  validate(startStaffEnrollmentSchema),
  asyncHandler(controller.startEnrollment)
);
router.get(
  "/staff-enrollment/:sessionId",
  requireAnyMenuAccess(ENROLL_MENUS, "view"),
  validate(staffEnrollmentSessionSchema),
  asyncHandler(controller.enrollmentStatus)
);
router.post(
  "/staff-enrollment/:sessionId/cancel",
  requireAnyMenuAccess(ENROLL_MENUS, "create"),
  validate(staffEnrollmentSessionSchema),
  asyncHandler(controller.cancelEnrollment)
);

export default router;
