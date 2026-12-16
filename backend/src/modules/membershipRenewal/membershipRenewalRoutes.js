import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./membershipRenewalControllers.js";
import {
  createMembershipRenewalSchema,
  deleteMembershipRenewalSchema,
  getMembershipRenewalSchema,
  listMembershipRenewalsSchema,
} from "./membershipRenewalValidation.js";

const router = Router();

router.get("/", validate(listMembershipRenewalsSchema), asyncHandler(controller.listMembershipRenewals));
router.get("/:id", validate(getMembershipRenewalSchema), asyncHandler(controller.getMembershipRenewal));
router.post("/", validate(createMembershipRenewalSchema), asyncHandler(controller.createMembershipRenewal));
router.delete("/:id", validate(deleteMembershipRenewalSchema), asyncHandler(controller.deleteMembershipRenewal));

export default router;