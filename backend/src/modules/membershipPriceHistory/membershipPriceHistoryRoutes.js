import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./membershipPriceHistoryControllers.js";
import {
  getMembershipPriceHistorySchema,
  listMembershipPriceHistorySchema,
} from "./membershipPriceHistoryValidation.js";

const router = Router();

router.get("/", validate(listMembershipPriceHistorySchema), asyncHandler(controller.listMembershipPriceHistory));
router.get("/:id", validate(getMembershipPriceHistorySchema), asyncHandler(controller.getMembershipPriceHistory));

export default router;