import { z } from "zod";

const statuses = ["ACTIVE", "INACTIVE"];

export const listStaffRegistrationsSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      deviceId: z.string().optional(),
      status: z.enum(statuses).optional(),
    })
    .default({}),
});

export const availableStaffSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      deviceId: z.string().optional(),
    })
    .default({}),
});

export const availableStaffDevicesSchema = z.object({
  query: z
    .object({
      branchId: z.string().optional(),
    })
    .default({}),
});

export const staffRegistrationIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

export const startStaffEnrollmentSchema = z.object({
  body: z.object({
    userId: z.string().trim().min(1),
    deviceId: z.string().trim().min(1),
  }),
});

export const staffEnrollmentSessionSchema = z.object({
  params: z.object({ sessionId: z.string().uuid() }),
});

export const changeStaffRegistrationStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({ status: z.enum(statuses) }),
});
