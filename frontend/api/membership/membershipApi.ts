import { api } from "../axios";
import { get, patch, post, remove } from "../http";
import type {
  DiscountType,
  Gender,
  Membership,
  MembershipBoardRow,
  MembershipStats,
  MembershipStatus,
  RegisterMembershipInput,
} from "../types";
import type { ApiSuccess } from "../types";

const PATH = "/memberships";

export type CreateMembershipInput = {
  memberId: string;
  planId: string;
  planPriceId: string;
  trainingTypeId: string;
  shiftId: string;
  durationMonths: number;
  monthlyPrice: string | number;
  subtotal: string | number;
  discountType?: DiscountType;
  discountValue?: string | number;
  discountAmount?: string | number;
  discountReason?: string;
  totalAmount: string | number;
  startDate: string | Date;
  expiryDate: string | Date;
  activatedAt?: string | Date;
  status?: MembershipStatus;
};

export type UpdateMembershipInput = Partial<
  Omit<
    CreateMembershipInput,
    "memberId" | "planId" | "planPriceId" | "trainingTypeId" | "shiftId"
  >
> & {
  discountType?: DiscountType | null;
  discountValue?: string | number | null;
  discountReason?: string | null;
  activatedAt?: string | Date | null;
};

export type ListMembershipParams = {
  memberId?: string;
  status?: MembershipStatus;
  shiftId?: string;
  planId?: string;
  trainingTypeId?: string;
  branchId?: string;
  gender?: Gender;
  search?: string;
};

export const membershipApi = {
  stats: () => get<MembershipStats>(`${PATH}/stats`),

  list: (params?: ListMembershipParams) =>
    get<MembershipBoardRow[]>(PATH, params),

  getById: (id: string) => get<Membership>(`${PATH}/${id}`),

  register: (body: RegisterMembershipInput) =>
    post<Membership, RegisterMembershipInput>(`${PATH}/register`, body),

  create: (body: CreateMembershipInput) =>
    post<Membership, CreateMembershipInput>(PATH, body),

  update: (id: string, body: UpdateMembershipInput) =>
    patch<Membership, UpdateMembershipInput>(`${PATH}/${id}`, body),

  delete: (id: string) => remove(`${PATH}/${id}`),

  renew: async (
    id: string,
    body: Omit<RegisterMembershipInput["membership"], "startDate"> & {
      startDate: string;
      payment: NonNullable<RegisterMembershipInput["payment"]>;
    }
  ) => {
    // Safety-net timeout only — server returns after DB commit and does not wait on device restore.
    const { data } = await api.post<ApiSuccess<Membership>>(
      `${PATH}/${id}/renew`,
      body,
      { timeout: 60_000 }
    );
    return data.data;
  },

  updateFull: (id: string, body: Omit<RegisterMembershipInput, "membership"> & {
    membership: RegisterMembershipInput["membership"];
  }) => patch<Membership, typeof body>(`${PATH}/${id}/edit`, body),
};