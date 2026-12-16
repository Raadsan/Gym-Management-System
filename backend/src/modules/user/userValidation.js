import { z } from "zod";
import { RECORD_STATUSES } from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

const usernameField = z
  .string()
  .trim()
  .min(3)
  .max(30)
  .regex(/^[a-zA-Z0-9_.]+$/, "Use letters, numbers, dots, or underscores");

export const listUsersSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      roleId: z.string().min(1).optional(),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .default({}),
});

export const getUserSchema = idParam;

export const createUserSchema = z.object({
  body: z
    .object({
      fullName: z.string().trim().min(1).max(191),
      username: usernameField,
      email: z.string().trim().email(),
      password: z.string().min(6),
      confirmPassword: z.string().min(6),
      roleId: z.string().min(1),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .refine((body) => body.password === body.confirmPassword, {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    }),
});

export const updateUserSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      fullName: z.string().trim().min(1).max(191).optional(),
      username: usernameField.optional(),
      email: z.string().trim().email().optional(),
      password: z.string().min(6).optional(),
      confirmPassword: z.string().min(6).optional(),
      roleId: z.string().min(1).optional(),
      status: z.enum(RECORD_STATUSES).optional(),
    })
    .refine((body) => Object.keys(body).length > 0, {
      message: "At least one field is required",
    })
    .refine(
      (body) => !body.password || body.password === body.confirmPassword,
      { message: "Passwords do not match", path: ["confirmPassword"] }
    ),
});

export const deleteUserSchema = idParam;
