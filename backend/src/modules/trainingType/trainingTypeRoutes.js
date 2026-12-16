import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./trainingTypeControllers.js";
import {
  createTrainingTypeSchema,
  deleteTrainingTypeSchema,
  getTrainingTypeSchema,
  listTrainingTypesSchema,
  updateTrainingTypeSchema,
  patchTrainingTypeStatusSchema,
} from "./trainingTypeValidation.js";

const router = Router();

router.get("/", validate(listTrainingTypesSchema), asyncHandler(controller.listTrainingTypes));
router.get("/:id", validate(getTrainingTypeSchema), asyncHandler(controller.getTrainingType));
router.post("/", validate(createTrainingTypeSchema), asyncHandler(controller.createTrainingType));
router.patch("/:id", validate(updateTrainingTypeSchema), asyncHandler(controller.updateTrainingType));
router.patch(
  "/:id/status",
  validate(patchTrainingTypeStatusSchema),
  asyncHandler(controller.patchTrainingTypeStatus)
);
router.delete("/:id", validate(deleteTrainingTypeSchema), asyncHandler(controller.deleteTrainingType));

export default router;