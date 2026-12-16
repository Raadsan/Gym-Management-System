import { api } from "../axios";
import { get, put, post, remove } from "../http";
import type { GymUser, RecordStatus, RoleListMeta } from "../types";

const PATH = "/users";

export type UserListParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  roleId?: string;
  status?: RecordStatus;
};

export type CreateUserInput = {
  fullName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  roleId: string;
  status?: RecordStatus;
};

export type UpdateUserInput = {
  fullName?: string;
  username?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  roleId?: string;
  status?: RecordStatus;
};

export const userApi = {
  list: async (params?: UserListParams) => {
    const { data } = await api.get<{
      ok: true;
      data: GymUser[];
      meta: RoleListMeta;
    }>(PATH, { params });
    return { items: data.data, meta: data.meta };
  },
  getById: (id: string) => get<GymUser>(`${PATH}/${id}`),
  create: (body: CreateUserInput) => post<GymUser, CreateUserInput>(PATH, body),
  update: (id: string, body: UpdateUserInput) =>
    put<GymUser, UpdateUserInput>(`${PATH}/${id}`, body),
  delete: (id: string) => remove(`${PATH}/${id}`),
};
