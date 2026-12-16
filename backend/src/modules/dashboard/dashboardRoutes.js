import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./dashboardControllers.js";
import { dashboardOverviewSchema } from "./dashboardValidation.js";

const router = Router();

router.get(
  "/overview",
  validate(dashboardOverviewSchema),
  asyncHandler(controller.dashboardOverview)
);

export default router;
