import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./menuControllers.js";
import {
  createMenuSchema,
  deleteMenuSchema,
  getMenuSchema,
  listMenusSchema,
  updateMenuSchema,
} from "./menuValidation.js";

const router = Router();

router.get("/", validate(listMenusSchema), asyncHandler(controller.listMenus));
router.post("/seed-defaults", asyncHandler(controller.seedDefaultMenus));
router.get("/:id", validate(getMenuSchema), asyncHandler(controller.getMenu));
router.post("/", validate(createMenuSchema), asyncHandler(controller.createMenu));
router.put("/:id", validate(updateMenuSchema), asyncHandler(controller.updateMenu));
router.delete("/:id", validate(deleteMenuSchema), asyncHandler(controller.deleteMenu));

export default router;
