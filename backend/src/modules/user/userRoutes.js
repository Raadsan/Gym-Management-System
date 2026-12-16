import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./userControllers.js";
import {
  createUserSchema,
  deleteUserSchema,
  getUserSchema,
  listUsersSchema,
  updateUserSchema,
} from "./userValidation.js";

const router = Router();

router.get("/", validate(listUsersSchema), asyncHandler(controller.listUsers));
router.get("/:id", validate(getUserSchema), asyncHandler(controller.getUser));
router.post("/", validate(createUserSchema), asyncHandler(controller.createUser));
router.put("/:id", validate(updateUserSchema), asyncHandler(controller.updateUser));
router.delete("/:id", validate(deleteUserSchema), asyncHandler(controller.deleteUser));

export default router;
