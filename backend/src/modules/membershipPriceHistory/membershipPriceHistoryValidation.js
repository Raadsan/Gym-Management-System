import { z } from "zod";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listMembershipPriceHistorySchema = z.object({
  query: z
    .object({
      planPriceId: z.string().min(1).optional(),
    })
    .default({}),
});

export const getMembershipPriceHistorySchema = idParam;