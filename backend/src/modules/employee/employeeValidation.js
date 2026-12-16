import { z } from "zod";
import {
  EMPLOYEE_POSITIONS,
  GENDERS,
  RECORD_STATUSES,
} from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

const salaryDecimal = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((s) => s.length > 0, { message: "Salary is required" })
  .refine((s) => {
    const n = Number(s);
    return Number.isFinite(n) && n > 0;
  }, { message: "Salary must be greater than zero" })
  .refine((s) => /^\d+(\.\d{1,2})?$/.test(s), {
    message: "Salary must have at most 2 decimal places",
  })
  .transform((s) => Number(s).toFixed(2));

const dateField = z.coerce.date();

export const listEmployeesSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      gender: z.enum(GENDERS).optional(),
      position: z.enum(EMPLOYEE_POSITIONS).optional(),
      shiftId: z.string().min(1).optional(),
      branchId: z.string().min(1).optional(),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .default({}),
});

export const getEmployeeSchema = idParam;

const employeeBody = z.object({
  fullName: z.string().min(1).max(191),
  phone: z.string().min(1).max(32),
  gender: z.enum(GENDERS),
  address: z.string().max(2000).optional().nullable(),
  position: z.enum(EMPLOYEE_POSITIONS),
  hireDate: dateField,
  shiftIds: z.array(z.string().min(1)).min(1, "Select at least one shift"),
  branchId: z.string().min(1),
  salary: salaryDecimal,
  salaryEffectiveDate: dateField,
  status: z.enum(RECORD_STATUSES).optional(),
});

export const createEmployeeSchema = z.object({
  body: employeeBody,
});

export const updateEmployeeSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: employeeBody
    .omit({ salary: true, salaryEffectiveDate: true })
    .partial()
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required",
    }),
});

export const updateEmployeeSalarySchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    salary: salaryDecimal,
    salaryEffectiveDate: dateField,
  }),
});

export const changeEmployeeStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    status: z.enum(RECORD_STATUSES),
  }),
});

export const deleteEmployeeSchema = idParam;