import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./shiftControllers.js";
import {
  createShiftSchema,
  deleteShiftSchema,
  getShiftSchema,
  listShiftsSchema,
  updateShiftSchema,
  replaceShiftDaysSchema,
  patchShiftStatusSchema,
} from "./shiftValidation.js";

const router = Router();

router.get("/", validate(listShiftsSchema), asyncHandler(controller.listShifts));
router.get("/:id/days", validate(getShiftSchema), asyncHandler(controller.listShiftDays));
router.put(
  "/:id/days",
  validate(replaceShiftDaysSchema),
  asyncHandler(controller.replaceShiftDays)
);
router.patch(
  "/:id/status",
  validate(patchShiftStatusSchema),
  asyncHandler(controller.patchShiftStatus)
);
router.get("/:id", validate(getShiftSchema), asyncHandler(controller.getShift));
router.post("/", validate(createShiftSchema), asyncHandler(controller.createShift));
router.patch("/:id", validate(updateShiftSchema), asyncHandler(controller.updateShift));
router.delete("/:id", validate(deleteShiftSchema), asyncHandler(controller.deleteShift));

export default router;