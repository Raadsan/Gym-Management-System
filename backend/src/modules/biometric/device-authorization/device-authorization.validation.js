import { z } from "zod";

export const deviceIdParamSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

export const reconcileSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      apply: z.boolean().optional().default(false),
    })
    .default({ apply: false }),
});

export const auditListSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  query: z.object({
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).max(100).optional(),
    failedOnly: z
      .union([z.boolean(), z.enum(["true", "false"])])
      .optional()
      .transform((v) => v === true || v === "true"),
  }),
});
