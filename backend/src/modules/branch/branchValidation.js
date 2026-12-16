import { z } from "zod";
import { RECORD_STATUSES } from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

const dateField = z.coerce.date();

const optionalEmail = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null) return null;
    const s = String(v).trim();
    return s.length ? s : null;
  })
  .refine((v) => v == null || z.string().email().safeParse(v).success, {
    message: "Email must be a valid email address",
  });

const optionalManagerId = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null) return null;
    const s = String(v).trim();
    return s.length ? s : null;
  });

const optionalDescription = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null) return null;
    const s = String(v).trim();
    return s.length ? s : null;
  })
  .refine((v) => v == null || v.length <= 2000, {
    message: "Description must be at most 2000 characters",
  });

const branchBody = z.object({
  branchName: z.string().min(1).max(191),
  phone: z.string().min(1).max(32),
  email: optionalEmail,
  address: z.string().min(1).max(2000),
  city: z.string().min(1).max(100),
  managerId: optionalManagerId,
  openingDate: dateField,
  status: z.enum(RECORD_STATUSES).optional(),
  description: optionalDescription,
});

export const listBranchesSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      status: z.enum(RECORD_STATUSES).optional(),
      city: z.string().optional(),
    })
    .default({}),
});

export const getBranchSchema = idParam;

export const createBranchSchema = z.object({
  body: branchBody,
});

export const updateBranchSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: branchBody.partial().refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  }),
});

export const changeBranchStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    status: z.enum(RECORD_STATUSES),
  }),
});

export const deleteBranchSchema = idParam;

export const branchDetailStatsSchema = idParam;
