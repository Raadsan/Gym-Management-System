import { z } from "zod";

export const startEnrollmentSchema = z.object({
  body: z.object({
    memberId: z.string().trim().min(1),
    deviceId: z.string().trim().min(1).optional(),
  }),
});

export const enrollmentSessionSchema = z.object({
  params: z.object({ sessionId: z.string().uuid() }),
});

export const memberEnrollmentSchema = z.object({
  params: z.object({ memberId: z.string().trim().min(1) }),
});
