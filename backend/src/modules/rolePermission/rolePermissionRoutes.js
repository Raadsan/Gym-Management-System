import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./rolePermissionControllers.js";
import {
  listRolePermissionsSchema,
  permissionsSummarySchema,
  saveRolePermissionsSchema,
} from "./rolePermissionValidation.js";

const router = Router();

router.get(
  "/summary",
  validate(permissionsSummarySchema),
  asyncHandler(controller.permissionsSummary)
);
router.get(
  "/",
  validate(listRolePermissionsSchema),
  asyncHandler(controller.listRolePermissions)
);
router.post(
  "/bulk",
  validate(saveRolePermissionsSchema),
  asyncHandler(controller.saveRolePermissions)
);

export default router;
