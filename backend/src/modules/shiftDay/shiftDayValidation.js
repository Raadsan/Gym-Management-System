import { z } from "zod";
import { WEEK_DAYS } from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listShiftDaysSchema = z.object({
  query: z
    .object({
      shiftId: z.string().min(1).optional(),
    })
    .default({}),
});

export const getShiftDaySchema = idParam;

export const createShiftDaySchema = z.object({
  body: z.object({
    shiftId: z.string().min(1),
    day: z.enum(WEEK_DAYS),
  }),
});

export const deleteShiftDaySchema = idParam;