import { z } from "zod";
import { GENDERS, RECORD_STATUSES, WEEK_DAYS } from "../../constants/enums.js";

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listShiftsSchema = z.object({
  query: z
    .object({
      status: z.enum(RECORD_STATUSES).optional(),
      gender: z.enum(GENDERS).optional(),
    })
    .default({}),
});

export const getShiftSchema = idParam;

const shiftTimeBody = z
  .object({
    name: z.string().min(1).max(191),
    gender: z.enum(GENDERS),
    startTime: z.string().regex(timeRegex, "Use HH:mm format"),
    endTime: z.string().regex(timeRegex, "Use HH:mm format"),
    description: z.string().optional(),
    status: z.enum(RECORD_STATUSES).optional(),
    workingDays: z.array(z.enum(WEEK_DAYS)).min(1).optional(),
  })
  .refine((data) => data.startTime < data.endTime, {
    message: "Start time must be before end time",
    path: ["endTime"],
  });

export const createShiftSchema = z.object({
  body: shiftTimeBody,
});

export const updateShiftSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      name: z.string().min(1).max(191).optional(),
      gender: z.enum(GENDERS).optional(),
      startTime: z.string().regex(timeRegex).optional(),
      endTime: z.string().regex(timeRegex).optional(),
      description: z.string().nullable().optional(),
      status: z.enum(RECORD_STATUSES).optional(),
      workingDays: z.array(z.enum(WEEK_DAYS)).min(1).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required",
    })
    .refine(
      (data) => {
        if (!data.startTime || !data.endTime) return true;
        return data.startTime < data.endTime;
      },
      { message: "Start time must be before end time", path: ["endTime"] }
    ),
});

export const replaceShiftDaysSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    workingDays: z.array(z.enum(WEEK_DAYS)).min(1),
  }),
});

export const patchShiftStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    status: z.enum(RECORD_STATUSES),
  }),
});

export const deleteShiftSchema = idParam;