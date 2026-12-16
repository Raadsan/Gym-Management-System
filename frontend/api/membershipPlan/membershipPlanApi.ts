import { get, patch, post, remove } from "../http";
import type { MembershipPlan, RecordStatus } from "../types";

const PATH = "/membership-plans";

export type CreateMembershipPlanInput = {
  name: string;
  description?: string;
  durationType?: string;
  status?: RecordStatus;
};

export type UpdateMembershipPlanInput = Partial<CreateMembershipPlanInput> & {
  description?: string | null;
};

export const membershipPlanApi = {
  list: (params?: { status?: RecordStatus }) =>
    get<MembershipPlan[]>(PATH, params),

  getById: (id: string) => get<MembershipPlan>(`${PATH}/${id}`),

  create: (body: CreateMembershipPlanInput) =>
    post<MembershipPlan, CreateMembershipPlanInput>(PATH, body),

  update: (id: string, body: UpdateMembershipPlanInput) =>
    patch<MembershipPlan, UpdateMembershipPlanInput>(`${PATH}/${id}`, body),

  delete: (id: string) => remove(`${PATH}/${id}`),
};