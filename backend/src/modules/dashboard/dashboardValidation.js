import { z } from "zod";

export const dashboardOverviewSchema = z.object({
  query: z
    .object({
      from: z.string().optional(),
      to: z.string().optional(),
    })
    .default({}),
});
