import { z } from "zod";

const decisions = ["ALLOWED", "DENIED"];
const reasons = [
  "MEMBER_NOT_FOUND",
  "BIOMETRIC_NOT_REGISTERED",
  "BIOMETRIC_INACTIVE",
  "AUTHORIZATION_DISABLED",
  "BIOMETRIC_RESTORE_REQUIRED",
  "BIOMETRIC_TEMPLATE_REMOVED",
  "BIOMETRIC_TEMPLATE_UNVERIFIED",
  "LIFECYCLE_JOB_BLOCKING",
  "DEVICE_INACTIVE",
  "MEMBERSHIP_NOT_FOUND",
  "MEMBERSHIP_PENDING",
  "MEMBERSHIP_SUSPENDED",
  "MEMBERSHIP_CANCELLED",
  "MEMBERSHIP_EXPIRED",
  "MEMBERSHIP_NOT_STARTED",
  "PAYMENT_INCOMPLETE",
  "MEMBER_BRANCH_MISMATCH",
];

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const listScansSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      branchId: z.string().optional(),
      deviceId: z.string().optional(),
      decision: z.enum(decisions).optional(),
      denialReason: z.enum(reasons).optional(),
      dateFrom: date.optional(),
      dateTo: date.optional(),
    })
    .default({}),
});

export const dailySchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      branchId: z.string().optional(),
      date: date.optional(),
    })
    .default({}),
});

export const statsSchema = z.object({
  query: z.object({ branchId: z.string().optional() }).default({}),
});

export const scanIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

const reportFilters = {
  branchId: z.string().optional(),
  deviceId: z.string().optional(),
  memberId: z.string().optional(),
  decision: z.enum(decisions).optional(),
  denialReason: z.enum(reasons).optional(),
};

export const dailyReportSchema = z.object({
  query: z.object({ date: date.optional(), ...reportFilters }).default({}),
});

export const weeklyReportSchema = z.object({
  query: z.object({
    date: date.optional(),
    dateFrom: date.optional(),
    dateTo: date.optional(),
    ...reportFilters,
  }).default({}),
});

export const monthlyReportSchema = z.object({
  query: z.object({
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    ...reportFilters,
  }).default({}),
});

export const exportReportSchema = z.object({
  query: z.object({
    report: z.enum(["daily", "weekly", "monthly"]).optional(),
    date: date.optional(),
    dateFrom: date.optional(),
    dateTo: date.optional(),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    ...reportFilters,
  }).default({}),
});

export const syncSchema = z.object({
  body: z
    .object({
      deviceId: z.string().trim().min(1).optional(),
      all: z.boolean().optional(),
    })
    .refine((body) => Boolean(body.deviceId) !== Boolean(body.all), {
      message: "Provide either deviceId or all",
    }),
});
