import { get, post, remove } from "../http";
import type { DiscountType, MembershipRenewal } from "../types";

const PATH = "/membership-renewals";

export type CreateMembershipRenewalInput = {
  membershipId: string;
  planId: string;
  trainingTypeId: string;
  shiftId: string;
  durationMonths: number;
  startDate: string | Date;
  discountType?: DiscountType;
  discountValue?: string | number;
  discountReason?: string;
  payment: {
    amountPaid: string | number;
    paymentMethod?: import("../types").PaymentMethod;
    paymentDate?: string | Date;
    referenceNumber?: string;
    notes?: string;
  };
};

export const membershipRenewalApi = {
  list: (params?: { membershipId?: string }) =>
    get<MembershipRenewal[]>(PATH, params),

  getById: (id: string) => get<MembershipRenewal>(`${PATH}/${id}`),

  create: (body: CreateMembershipRenewalInput) =>
    post<MembershipRenewal, CreateMembershipRenewalInput>(PATH, body),

  delete: (id: string) => remove(`${PATH}/${id}`),
};