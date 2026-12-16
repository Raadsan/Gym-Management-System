import { z } from "zod";
import { DISCOUNT_TYPES, PAYMENT_METHODS } from "../../constants/enums.js";

const decimalString = z
  .union([z.string(), z.number()])
  .transform((v) => String(v));

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listMembershipRenewalsSchema = z.object({
  query: z
    .object({
      membershipId: z.string().min(1).optional(),
    })
    .default({}),
});

export const getMembershipRenewalSchema = idParam;

export const createMembershipRenewalSchema = z.object({
  body: z.object({
    membershipId: z.string().min(1),
    planId: z.string().min(1),
    trainingTypeId: z.string().min(1),
    shiftId: z.string().min(1),
    durationMonths: z.number().int().min(1).max(60),
    startDate: z.coerce.date(),
    discountType: z.enum(DISCOUNT_TYPES).optional(),
    discountValue: decimalString.optional(),
    discountReason: z.string().optional(),
    payment: z
      .object({
        amountPaid: decimalString,
        paymentMethod: z.enum(PAYMENT_METHODS).optional(),
        paymentDate: z.coerce.date().optional(),
        referenceNumber: z.string().max(64).optional(),
        notes: z.string().optional(),
      })
      .default({ amountPaid: "0" }),
  }),
});

export const deleteMembershipRenewalSchema = idParam;