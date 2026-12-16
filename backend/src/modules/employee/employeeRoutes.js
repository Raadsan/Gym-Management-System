import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import * as controller from "./employeeControllers.js";
import {
  changeEmployeeStatusSchema,
  createEmployeeSchema,
  deleteEmployeeSchema,
  getEmployeeSchema,
  listEmployeesSchema,
  updateEmployeeSalarySchema,
  updateEmployeeSchema,
} from "./employeeValidation.js";

const router = Router();

router.get("/stats", asyncHandler(controller.employeeStats));
router.get("/", validate(listEmployeesSchema), asyncHandler(controller.listEmployees));
router.get("/:id", validate(getEmployeeSchema), asyncHandler(controller.getEmployee));
router.post("/", validate(createEmployeeSchema), asyncHandler(controller.createEmployee));
router.put("/:id", validate(updateEmployeeSchema), asyncHandler(controller.updateEmployee));
router.patch(
  "/:id/salary",
  validate(updateEmployeeSalarySchema),
  asyncHandler(controller.updateEmployeeSalary)
);
router.patch(
  "/:id/status",
  validate(changeEmployeeStatusSchema),
  asyncHandler(controller.changeEmployeeStatus)
);
router.delete("/:id", validate(deleteEmployeeSchema), asyncHandler(controller.deleteEmployee));

export default router;