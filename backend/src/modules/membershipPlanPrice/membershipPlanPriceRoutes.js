import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./membershipPlanPriceControllers.js";
import {
  createMembershipPlanPriceSchema,
  deleteMembershipPlanPriceSchema,
  getMembershipPlanPriceSchema,
  listMembershipPlanPricesSchema,
  updateMembershipPlanPriceSchema,
} from "./membershipPlanPriceValidation.js";

const router = Router();

router.get("/", validate(listMembershipPlanPricesSchema), asyncHandler(controller.listMembershipPlanPrices));
router.get("/:id", validate(getMembershipPlanPriceSchema), asyncHandler(controller.getMembershipPlanPrice));
router.post("/", validate(createMembershipPlanPriceSchema), asyncHandler(controller.createMembershipPlanPrice));
router.patch("/:id", validate(updateMembershipPlanPriceSchema), asyncHandler(controller.updateMembershipPlanPrice));
router.delete("/:id", validate(deleteMembershipPlanPriceSchema), asyncHandler(controller.deleteMembershipPlanPrice));

export default router;