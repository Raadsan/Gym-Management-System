import { z } from "zod";

const statuses = ["ACTIVE", "INACTIVE"];

export const listRegistrationsSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      branchId: z.string().optional(),
      deviceId: z.string().optional(),
      status: z.enum(statuses).optional(),
    })
    .default({}),
});

export const availableMembersSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      branchId: z.string().min(1),
      deviceId: z.string().min(1),
    })
    .default({}),
});

export const availableDevicesSchema = z.object({
  query: z
    .object({
      branchId: z.string().optional(),
    })
    .default({}),
});

export const registrationIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

export const createRegistrationSchema = z.object({
  body: z.object({
    memberId: z.string().trim().min(1),
    deviceId: z.string().trim().min(1),
    deviceUserId: z.string().trim().min(1).max(100),
  }),
});

export const updateRegistrationSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      deviceUserId: z.string().trim().min(1).max(100).optional(),
      status: z.enum(statuses).optional(),
    })
    .refine((data) => data.deviceUserId != null || data.status != null, {
      message: "At least one field is required",
    }),
});

export const changeRegistrationStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({ status: z.enum(statuses) }),
});
