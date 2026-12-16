import { z } from "zod";
import {
  DISCOUNT_TYPES,
  GENDERS,
  MEMBERSHIP_STATUSES,
  PAYMENT_METHODS,
} from "../../constants/enums.js";

const decimalString = z
  .union([z.string(), z.number()])
  .transform((v) => String(v));

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listMembershipsSchema = z.object({
  query: z
    .object({
      memberId: z.string().min(1).optional(),
      status: z.enum(MEMBERSHIP_STATUSES).optional(),
      shiftId: z.string().min(1).optional(),
      planId: z.string().min(1).optional(),
      trainingTypeId: z.string().min(1).optional(),
      branchId: z.string().min(1).optional(),
      gender: z.enum(GENDERS).optional(),
      search: z.string().optional(),
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(500).optional(),
    })
    .default({}),
});

export const registerMembershipSchema = z.object({
  body: z.object({
    member: z.object({
      fullName: z.string().min(1).max(191),
      phone: z.string().min(1).max(32),
      gender: z.enum(GENDERS),
      branchId: z.string().min(1),
    }),
    membership: z.object({
      planId: z.string().min(1),
      trainingTypeId: z.string().min(1),
      shiftId: z.string().min(1),
      durationMonths: z.number().int().min(1).max(60),
      startDate: z.coerce.date(),
      discountType: z.enum(DISCOUNT_TYPES).optional(),
      discountValue: decimalString.optional(),
      discountReason: z.string().optional(),
    }),
    payment: z
      .object({
        amountPaid: decimalString,
        paymentMethod: z.enum(PAYMENT_METHODS).optional(),
        paymentDate: z.coerce.date().optional(),
        referenceNumber: z.string().max(64).optional(),
        notes: z.string().optional(),
      })
      .optional(),
  }),
});

export const getMembershipSchema = idParam;

export const createMembershipSchema = z.object({
  body: z.object({
    memberId: z.string().min(1),
    planId: z.string().min(1),
    planPriceId: z.string().min(1),
    trainingTypeId: z.string().min(1),
    shiftId: z.string().min(1),
    durationMonths: z.number().int().min(1),
    monthlyPrice: decimalString,
    subtotal: decimalString,
    discountType: z.enum(DISCOUNT_TYPES).optional(),
    discountValue: decimalString.optional(),
    discountAmount: decimalString.optional(),
    discountReason: z.string().optional(),
    totalAmount: decimalString,
    startDate: z.coerce.date(),
    expiryDate: z.coerce.date(),
    activatedAt: z.coerce.date().optional(),
    status: z.enum(MEMBERSHIP_STATUSES).optional(),
  }),
});

export const updateMembershipSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      durationMonths: z.number().int().min(1).optional(),
      monthlyPrice: decimalString.optional(),
      subtotal: decimalString.optional(),
      discountType: z.enum(DISCOUNT_TYPES).nullable().optional(),
      discountValue: decimalString.nullable().optional(),
      discountAmount: decimalString.optional(),
      discountReason: z.string().nullable().optional(),
      totalAmount: decimalString.optional(),
      startDate: z.coerce.date().optional(),
      expiryDate: z.coerce.date().optional(),
      activatedAt: z.coerce.date().nullable().optional(),
      status: z.enum(MEMBERSHIP_STATUSES).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required",
    }),
});

export const deleteMembershipSchema = idParam;

export const editMembershipSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    member: z.object({
      fullName: z.string().min(1).max(191),
      phone: z.string().min(1).max(32),
      gender: z.enum(GENDERS),
      branchId: z.string().min(1),
    }),
    membership: z.object({
      planId: z.string().min(1),
      trainingTypeId: z.string().min(1),
      shiftId: z.string().min(1),
      durationMonths: z.number().int().min(1).max(60),
      startDate: z.coerce.date(),
      discountType: z.enum(DISCOUNT_TYPES).optional(),
      discountValue: decimalString.optional(),
      discountReason: z.string().optional(),
    }),
    payment: z
      .object({
        amountPaid: decimalString,
        paymentMethod: z.enum(PAYMENT_METHODS).optional(),
        paymentDate: z.coerce.date().optional(),
        referenceNumber: z.string().max(64).optional(),
        notes: z.string().optional(),
      })
      .optional(),
  }),
});

export const renewMembershipSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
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