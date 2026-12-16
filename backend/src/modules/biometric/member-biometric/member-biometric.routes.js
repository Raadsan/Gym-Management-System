import { Router } from "express";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { validate } from "../../../middleware/validate.js";
import { requireMenuAccess } from "../device-management/requireDeviceAccess.js";
import * as controller from "./member-biometric.controller.js";
import { ensureMemberBiometricMenu } from "./ensureMemberBiometricMenu.js";
import {
  availableDevicesSchema,
  availableMembersSchema,
  changeRegistrationStatusSchema,
  listRegistrationsSchema,
  registrationIdSchema,
  updateRegistrationSchema,
} from "./member-biometric.validation.js";

const MENU = "/dashboard/biometric/member-biometric";
const router = Router();

void ensureMemberBiometricMenu().catch((error) => {
  console.error("Failed to ensure Member Biometrics menu:", error.message);
});

router.get(
  "/members/available",
  requireMenuAccess(MENU, "view"),
  validate(availableMembersSchema),
  asyncHandler(controller.availableMembers)
);
router.get(
  "/available-devices",
  requireMenuAccess(MENU, "view"),
  validate(availableDevicesSchema),
  asyncHandler(controller.availableDevices)
);
router.get(
  "/member-biometric/device-users/:id",
  requireMenuAccess(MENU, "view"),
  validate(registrationIdSchema),
  asyncHandler(controller.deviceUsers)
);

const registrations = Router();
registrations.get(
  "/stats",
  requireMenuAccess(MENU, "view"),
  asyncHandler(controller.stats)
);
registrations.get(
  "/",
  requireMenuAccess(MENU, "view"),
  validate(listRegistrationsSchema),
  asyncHandler(controller.listRegistrations)
);
registrations.get(
  "/:id",
  requireMenuAccess(MENU, "view"),
  validate(registrationIdSchema),
  asyncHandler(controller.getRegistration)
);
registrations.patch(
  "/:id/status",
  requireMenuAccess(MENU, "update"),
  validate(changeRegistrationStatusSchema),
  asyncHandler(controller.changeStatus)
);
registrations.patch(
  "/:id",
  requireMenuAccess(MENU, "update"),
  validate(updateRegistrationSchema),
  asyncHandler(controller.updateRegistration)
);
registrations.delete(
  "/:id",
  requireMenuAccess(MENU, "delete"),
  validate(registrationIdSchema),
  asyncHandler(controller.deleteRegistration)
);

router.use("/member-biometric", registrations);

export default router;
