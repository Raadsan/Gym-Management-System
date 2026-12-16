import { z } from "zod";
import { GENDERS, RECORD_STATUSES } from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

const salaryDecimal = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((s) => s.length > 0, { message: "Salary is required" })
  .refine((s) => {
    const n = Number(s);
    return Number.isFinite(n) && n >= 0;
  }, { message: "Salary must be a non-negative number" })
  .refine(
    (s) => /^\d+(\.\d{1,2})?$/.test(s),
    { message: "Salary must have at most 2 decimal places" }
  )
  .transform((s) => Number(s).toFixed(2));

export const listTrainersSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      gender: z.enum(GENDERS).optional(),
      trainingTypeId: z.string().min(1).optional(),
      shiftId: z.string().min(1).optional(),
      branchId: z.string().min(1).optional(),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .default({}),
});

export const getTrainerSchema = idParam;

const shiftIdList = z
  .array(z.string().min(1))
  .min(1, { message: "Select at least one shift" })
  .transform((ids) => [...new Set(ids)]);

const trainerBody = z.object({
  fullName: z.string().min(1).max(191),
  phone: z.string().min(1).max(32),
  gender: z.enum(GENDERS),
  branchId: z.string().min(1),
  shiftIds: shiftIdList,
  salary: salaryDecimal,
  status: z.enum(RECORD_STATUSES).optional(),
});

export const createTrainerSchema = z.object({
  body: trainerBody,
});

export const updateTrainerSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: trainerBody
    .partial()
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required",
    }),
});

export const changeTrainerShiftSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    shiftIds: shiftIdList,
  }),
});

export const changeTrainerStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    status: z.enum(RECORD_STATUSES),
  }),
});

export const deleteTrainerSchema = idParam;