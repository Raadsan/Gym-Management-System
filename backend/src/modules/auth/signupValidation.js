import { z } from "zod";

export const signupSchema = z.object({
  body: z
    .object({
      fullName: z.string().trim().min(1).max(191),
      username: z
        .string()
        .trim()
        .min(3)
        .max(30)
        .regex(/^[a-zA-Z0-9_.]+$/, "Use letters, numbers, dots, or underscores"),
      email: z.string().trim().email(),
      password: z.string().min(6).max(128),
      confirmPassword: z.string().min(6).max(128),
    })
    .refine((body) => body.password === body.confirmPassword, {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    }),
});
