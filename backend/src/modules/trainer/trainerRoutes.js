import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./trainerControllers.js";
import {
  changeTrainerShiftSchema,
  changeTrainerStatusSchema,
  createTrainerSchema,
  deleteTrainerSchema,
  getTrainerSchema,
  listTrainersSchema,
  updateTrainerSchema,
} from "./trainerValidation.js";

const router = Router();

router.get("/stats", asyncHandler(controller.trainerStats));
router.get("/", validate(listTrainersSchema), asyncHandler(controller.listTrainers));
router.get("/:id", validate(getTrainerSchema), asyncHandler(controller.getTrainer));
router.post("/", validate(createTrainerSchema), asyncHandler(controller.createTrainer));
router.put("/:id", validate(updateTrainerSchema), asyncHandler(controller.updateTrainer));
router.patch("/:id/shift", validate(changeTrainerShiftSchema), asyncHandler(controller.changeTrainerShift));
router.patch("/:id/status", validate(changeTrainerStatusSchema), asyncHandler(controller.changeTrainerStatus));
router.delete("/:id", validate(deleteTrainerSchema), asyncHandler(controller.deleteTrainer));

export default router;