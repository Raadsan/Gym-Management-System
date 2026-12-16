import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./shiftDayControllers.js";
import {
  createShiftDaySchema,
  deleteShiftDaySchema,
  getShiftDaySchema,
  listShiftDaysSchema,
} from "./shiftDayValidation.js";

const router = Router();

router.get("/", validate(listShiftDaysSchema), asyncHandler(controller.listShiftDays));
router.get("/:id", validate(getShiftDaySchema), asyncHandler(controller.getShiftDay));
router.post("/", validate(createShiftDaySchema), asyncHandler(controller.createShiftDay));
router.delete("/:id", validate(deleteShiftDaySchema), asyncHandler(controller.deleteShiftDay));

export default router;