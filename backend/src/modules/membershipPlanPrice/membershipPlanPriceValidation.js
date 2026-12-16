import { z } from "zod";

const decimalString = z
  .union([z.string(), z.number()])
  .transform((v) => String(v));

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listMembershipPlanPricesSchema = z.object({
  query: z
    .object({
      planId: z.string().min(1).optional(),
      trainingTypeId: z.string().min(1).optional(),
    })
    .default({}),
});

export const getMembershipPlanPriceSchema = idParam;

export const createMembershipPlanPriceSchema = z.object({
  body: z.object({
    planId: z.string().min(1),
    trainingTypeId: z.string().min(1),
    monthlyPrice: decimalString,
  }),
});

export const updateMembershipPlanPriceSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    monthlyPrice: decimalString,
    reason: z.string().optional(),
    changedBy: z.string().optional(),
  }),
});

export const deleteMembershipPlanPriceSchema = idParam;