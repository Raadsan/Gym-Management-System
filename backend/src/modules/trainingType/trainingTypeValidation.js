import { z } from "zod";
import { RECORD_STATUSES } from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listTrainingTypesSchema = z.object({
  query: z
    .object({
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .default({}),
  body: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const getTrainingTypeSchema = idParam;

export const createTrainingTypeSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(191),
    slug: z.string().min(1).max(191).optional(),
    description: z.string().optional(),
    status: z.enum(RECORD_STATUSES).optional(),
  }),
});

export const updateTrainingTypeSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      name: z.string().min(1).max(191).optional(),
      slug: z.string().min(1).max(191).optional(),
      description: z.string().nullable().optional(),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required",
    }),
});

export const deleteTrainingTypeSchema = idParam;

export const patchTrainingTypeStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    status: z.enum(RECORD_STATUSES),
  }),
});