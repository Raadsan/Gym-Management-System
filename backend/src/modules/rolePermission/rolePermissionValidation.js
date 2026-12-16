import { z } from "zod";

const flags = z.object({
  menuId: z.string().min(1),
  canView: z.boolean(),
  canCreate: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
});

export const permissionsSummarySchema = z.object({
  query: z.object({}).default({}),
});

export const listRolePermissionsSchema = z.object({
  query: z.object({
    roleId: z.string().min(1),
  }),
});

export const saveRolePermissionsSchema = z.object({
  body: z.object({
    roleId: z.string().min(1),
    permissions: z.array(flags),
  }),
});
