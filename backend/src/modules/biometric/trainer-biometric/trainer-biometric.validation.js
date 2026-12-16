import { z } from "zod";

export const trainerEnrollmentStatusSchema = z.object({
  params: z.object({ trainerId: z.string().min(1) }),
});

export const availableTrainerDevicesSchema = z.object({
  query: z
    .object({
      branchId: z.string().optional(),
      trainerId: z.string().optional(),
    })
    .default({}),
});

export const startTrainerEnrollmentSchema = z.object({
  body: z.object({
    trainerId: z.string().trim().min(1),
    deviceId: z.string().trim().min(1).optional(),
  }),
});

export const trainerEnrollmentSessionSchema = z.object({
  params: z.object({ sessionId: z.string().uuid() }),
});
