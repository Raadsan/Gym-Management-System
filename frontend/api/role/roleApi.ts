import { api } from "../axios";
import { get, put, post, remove } from "../http";
import type { RecordStatus, Role, RoleListMeta } from "../types";

const PATH = "/roles";

export type RoleListParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: RecordStatus;
};

export type CreateRoleInput = {
  name: string;
  description?: string | null;
  status?: RecordStatus;
};

export type UpdateRoleInput = Partial<CreateRoleInput>;

export const roleApi = {
  list: async (params?: RoleListParams) => {
    const { data } = await api.get<{
      ok: true;
      data: Role[];
      meta: RoleListMeta;
    }>(PATH, { params });
    return { items: data.data, meta: data.meta };
  },

  getById: (id: string) => get<Role>(`${PATH}/${id}`),

  create: (body: CreateRoleInput) => post<Role, CreateRoleInput>(PATH, body),

  update: (id: string, body: UpdateRoleInput) =>
    put<Role, UpdateRoleInput>(`${PATH}/${id}`, body),

  delete: (id: string) => remove(`${PATH}/${id}`),
};
