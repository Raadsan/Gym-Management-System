import { get } from "../http";
import type { MembershipPriceHistory } from "../types";

const PATH = "/membership-price-history";

export const membershipPriceHistoryApi = {
  list: (params?: { planPriceId?: string }) =>
    get<MembershipPriceHistory[]>(PATH, params),

  getById: (id: string) => get<MembershipPriceHistory>(`${PATH}/${id}`),
};