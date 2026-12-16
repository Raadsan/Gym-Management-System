import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./roleControllers.js";
import {
  createRoleSchema,
  deleteRoleSchema,
  getRoleSchema,
  listRolesSchema,
  updateRoleSchema,
} from "./roleValidation.js";

const router = Router();

router.get("/", validate(listRolesSchema), asyncHandler(controller.listRoles));
router.get("/:id", validate(getRoleSchema), asyncHandler(controller.getRole));
router.post("/", validate(createRoleSchema), asyncHandler(controller.createRole));
router.put("/:id", validate(updateRoleSchema), asyncHandler(controller.updateRole));
router.delete("/:id", validate(deleteRoleSchema), asyncHandler(controller.deleteRole));

export default router;
