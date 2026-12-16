import { Router } from "express";
import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { validate } from "../../../middleware/validate.js";
import * as controller from "./device-management.controller.js";
import * as deviceAuthController from "../device-authorization/device-authorization.controller.js";
import { requireDeviceAccess } from "./requireDeviceAccess.js";
import { ensureDeviceMenu } from "./ensureDeviceMenu.js";
import {
  changeDeviceStatusSchema,
  createDeviceSchema,
  deviceIdSchema,
  listDevicesSchema,
  updateDeviceSchema,
} from "./device-management.validation.js";
import {
  auditListSchema,
  reconcileSchema,
} from "../device-authorization/device-authorization.validation.js";

const router = Router();

void ensureDeviceMenu().catch((error) => {
  console.error("Failed to ensure Devices menu:", error.message);
});

router.get(
  "/stats",
  requireDeviceAccess("view"),
  asyncHandler(controller.deviceStats)
);
router.get(
  "/",
  requireDeviceAccess("view"),
  validate(listDevicesSchema),
  asyncHandler(controller.listDevices)
);
router.get(
  "/:id",
  requireDeviceAccess("view"),
  validate(deviceIdSchema),
  asyncHandler(controller.getDevice)
);
router.post(
  "/",
  requireDeviceAccess("create"),
  validate(createDeviceSchema),
  asyncHandler(controller.createDevice)
);
router.patch(
  "/:id/status",
  requireDeviceAccess("update"),
  validate(changeDeviceStatusSchema),
  asyncHandler(controller.changeDeviceStatus)
);
router.patch(
  "/:id",
  requireDeviceAccess("update"),
  validate(updateDeviceSchema),
  asyncHandler(controller.updateDevice)
);
router.delete(
  "/:id",
  requireDeviceAccess("delete"),
  validate(deviceIdSchema),
  asyncHandler(controller.deleteDevice)
);
router.post(
  "/:id/test-connection",
  requireDeviceAccess("view"),
  validate(deviceIdSchema),
  asyncHandler(controller.testDeviceConnection)
);
router.get(
  "/:id/status",
  requireDeviceAccess("view"),
  validate(deviceIdSchema),
  asyncHandler(controller.getDeviceStatus)
);
router.get(
  "/:id/info",
  requireDeviceAccess("view"),
  validate(deviceIdSchema),
  asyncHandler(controller.getDeviceInfo)
);

router.get(
  "/:id/authorization",
  requireDeviceAccess("view"),
  validate(deviceIdSchema),
  asyncHandler(deviceAuthController.getStatus)
);
router.post(
  "/:id/authorization/reconcile",
  requireDeviceAccess("update"),
  validate(reconcileSchema),
  asyncHandler(deviceAuthController.reconcile)
);
router.get(
  "/:id/authorization/audits",
  requireDeviceAccess("view"),
  validate(auditListSchema),
  asyncHandler(deviceAuthController.listAudits)
);

export default router;
