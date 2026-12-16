import { api } from "../axios";
import { get, patch, post, put, remove } from "../http";
import type {
  Branch,
  BranchDetailStats,
  BranchListMeta,
  BranchStats,
  RecordStatus,
} from "../types";

const PATH = "/branches";

export type BranchListParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: RecordStatus;
  city?: string;
};

export type CreateBranchInput = {
  branchName: string;
  phone: string;
  email?: string | null;
  address: string;
  city: string;
  managerId?: string | null;
  openingDate: string;
  status?: RecordStatus;
  description?: string | null;
};

export type UpdateBranchInput = Partial<CreateBranchInput>;

export const branchApi = {
  stats: () => get<BranchStats>(`${PATH}/stats`),

  list: async (params?: BranchListParams) => {
    const { data } = await api.get<{
      ok: true;
      data: Branch[];
      meta: BranchListMeta;
    }>(PATH, { params });
    return { items: data.data, meta: data.meta };
  },

  getById: (id: string) => get<Branch>(`${PATH}/${id}`),

  detailStats: (id: string) => get<BranchDetailStats>(`${PATH}/${id}/stats`),

  create: (body: CreateBranchInput) =>
    post<Branch, CreateBranchInput>(PATH, body),

  update: (id: string, body: UpdateBranchInput) =>
    put<Branch, UpdateBranchInput>(`${PATH}/${id}`, body),

  setStatus: (id: string, status: RecordStatus) =>
    patch<Branch, { status: RecordStatus }>(`${PATH}/${id}/status`, { status }),

  delete: (id: string) => remove(`${PATH}/${id}`),
};
