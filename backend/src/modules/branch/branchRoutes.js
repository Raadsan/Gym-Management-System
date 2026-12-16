import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./branchControllers.js";
import {
  branchDetailStatsSchema,
  changeBranchStatusSchema,
  createBranchSchema,
  deleteBranchSchema,
  getBranchSchema,
  listBranchesSchema,
  updateBranchSchema,
} from "./branchValidation.js";

const router = Router();

router.get("/stats", asyncHandler(controller.branchStats));
router.get("/", validate(listBranchesSchema), asyncHandler(controller.listBranches));
router.get(
  "/:id/stats",
  validate(branchDetailStatsSchema),
  asyncHandler(controller.getBranchDetailStats)
);
router.get("/:id", validate(getBranchSchema), asyncHandler(controller.getBranch));
router.post("/", validate(createBranchSchema), asyncHandler(controller.createBranch));
router.put("/:id", validate(updateBranchSchema), asyncHandler(controller.updateBranch));
router.patch(
  "/:id/status",
  validate(changeBranchStatusSchema),
  asyncHandler(controller.changeBranchStatus)
);
router.delete("/:id", validate(deleteBranchSchema), asyncHandler(controller.deleteBranch));

export default router;
