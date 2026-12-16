import { z } from "zod";
import { RECORD_STATUSES } from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listMembershipPlansSchema = z.object({
  query: z.object({ status: z.enum(RECORD_STATUSES).optional() }).default({}),
});

export const getMembershipPlanSchema = idParam;

export const createMembershipPlanSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(191),
    description: z.string().optional(),
    durationType: z.string().max(20).optional(),
    status: z.enum(RECORD_STATUSES).optional(),
  }),
});

export const updateMembershipPlanSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      name: z.string().min(1).max(191).optional(),
      description: z.string().nullable().optional(),
      durationType: z.string().max(20).optional(),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required",
    }),
});

export const deleteMembershipPlanSchema = idParam;