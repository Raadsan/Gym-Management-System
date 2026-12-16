import { z } from "zod";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listMenusSchema = z.object({
  query: z
    .object({
      tree: z.string().optional(),
      roleId: z.string().min(1).optional(),
    })
    .default({}),
});

export const getMenuSchema = idParam;

export const createMenuSchema = z.object({
  body: z.object({
    title: z.string().trim().min(1).max(160),
    url: z.string().trim().max(255).optional().nullable(),
    icon: z.string().trim().max(100).optional().nullable(),
    order: z.coerce.number().int().optional(),
    parentId: z.string().min(1).optional().nullable(),
  }),
});

export const updateMenuSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      title: z.string().trim().min(1).max(160).optional(),
      url: z.string().trim().max(255).nullable().optional(),
      icon: z.string().trim().max(100).nullable().optional(),
      order: z.coerce.number().int().optional(),
      parentId: z.string().min(1).nullable().optional(),
    })
    .refine((body) => Object.keys(body).length > 0, {
      message: "At least one field is required",
    }),
});

export const deleteMenuSchema = idParam;
