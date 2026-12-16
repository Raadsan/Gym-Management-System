import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./membershipControllers.js";
import {
  createMembershipSchema,
  deleteMembershipSchema,
  getMembershipSchema,
  listMembershipsSchema,
  editMembershipSchema,
  registerMembershipSchema,
  renewMembershipSchema,
  updateMembershipSchema,
} from "./membershipValidation.js";

const router = Router();

router.get("/stats", asyncHandler(controller.membershipStats));
router.get("/", validate(listMembershipsSchema), asyncHandler(controller.listMemberships));
router.post(
  "/register",
  validate(registerMembershipSchema),
  asyncHandler(controller.createMembershipRegistration)
);
router.patch(
  "/:id/edit",
  validate(editMembershipSchema),
  asyncHandler(controller.editMembershipHandler)
);
router.post(
  "/:id/renew",
  validate(renewMembershipSchema),
  asyncHandler(controller.renewMembershipHandler)
);
router.get("/:id", validate(getMembershipSchema), asyncHandler(controller.getMembership));
router.post("/", validate(createMembershipSchema), asyncHandler(controller.createMembership));
router.patch("/:id", validate(updateMembershipSchema), asyncHandler(controller.updateMembership));
router.delete("/:id", validate(deleteMembershipSchema), asyncHandler(controller.deleteMembership));

export default router;