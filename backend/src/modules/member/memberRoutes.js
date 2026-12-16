import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./memberControllers.js";
import {
  createMemberSchema,
  deleteMemberSchema,
  getMemberSchema,
  listMembersSchema,
  updateMemberSchema,
} from "./memberValidation.js";

const router = Router();

router.get("/", validate(listMembersSchema), asyncHandler(controller.listMembers));
router.get("/:id", validate(getMemberSchema), asyncHandler(controller.getMember));
router.post("/", validate(createMemberSchema), asyncHandler(controller.createMember));
router.patch("/:id", validate(updateMemberSchema), asyncHandler(controller.updateMember));
router.delete("/:id", validate(deleteMemberSchema), asyncHandler(controller.deleteMember));

export default router;