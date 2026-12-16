import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./membershipPlanControllers.js";
import {
  createMembershipPlanSchema,
  deleteMembershipPlanSchema,
  getMembershipPlanSchema,
  listMembershipPlansSchema,
  updateMembershipPlanSchema,
} from "./membershipPlanValidation.js";

const router = Router();

router.get("/", validate(listMembershipPlansSchema), asyncHandler(controller.listMembershipPlans));
router.get("/:id", validate(getMembershipPlanSchema), asyncHandler(controller.getMembershipPlan));
router.post("/", validate(createMembershipPlanSchema), asyncHandler(controller.createMembershipPlan));
router.patch("/:id", validate(updateMembershipPlanSchema), asyncHandler(controller.updateMembershipPlan));
router.delete("/:id", validate(deleteMembershipPlanSchema), asyncHandler(controller.deleteMembershipPlan));

export default router;