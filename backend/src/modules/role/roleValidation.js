import { z } from "zod";
import { RECORD_STATUSES } from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

const nameField = z.string().trim().min(1, "Name is required").max(191);

export const listRolesSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .default({}),
});

export const getRoleSchema = idParam;

export const createRoleSchema = z.object({
  body: z.object({
    name: nameField,
    description: z.string().max(5000).optional().nullable(),
    status: z.enum(RECORD_STATUSES).optional(),
  }),
});

export const updateRoleSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      name: nameField.optional(),
      description: z.string().max(5000).nullable().optional(),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required",
    }),
});

export const deleteRoleSchema = idParam;
