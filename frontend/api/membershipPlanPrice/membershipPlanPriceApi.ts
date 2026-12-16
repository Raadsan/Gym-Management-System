import { get, patch, post, remove } from "../http";
import type { MembershipPlanPrice } from "../types";

const PATH = "/membership-plan-prices";

export type CreateMembershipPlanPriceInput = {
  planId: string;
  trainingTypeId: string;
  monthlyPrice: string | number;
};

export type UpdateMembershipPlanPriceInput = {
  monthlyPrice: string | number;
  reason?: string;
  changedBy?: string;
};

export const membershipPlanPriceApi = {
  list: (params?: { planId?: string; trainingTypeId?: string }) =>
    get<MembershipPlanPrice[]>(PATH, params),

  getById: (id: string) => get<MembershipPlanPrice>(`${PATH}/${id}`),

  create: (body: CreateMembershipPlanPriceInput) =>
    post<MembershipPlanPrice, CreateMembershipPlanPriceInput>(PATH, body),

  update: (id: string, body: UpdateMembershipPlanPriceInput) =>
    patch<MembershipPlanPrice, UpdateMembershipPlanPriceInput>(
      `${PATH}/${id}`,
      body
    ),

  delete: (id: string) => remove(`${PATH}/${id}`),
};