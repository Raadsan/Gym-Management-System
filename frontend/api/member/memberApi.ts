import { get, patch, post, remove } from "../http";
import type { Gender, Member } from "../types";

const PATH = "/members";

export type CreateMemberInput = {
  memberCode: string;
  fullName: string;
  phone: string;
  email?: string;
  gender: Gender;
  dateOfBirth?: string | Date;
  address?: string;
  profilePhoto?: string;
};

export type UpdateMemberInput = Partial<CreateMemberInput> & {
  email?: string | null;
  dateOfBirth?: string | Date | null;
  address?: string | null;
  profilePhoto?: string | null;
};

export const memberApi = {
  list: (params?: { gender?: Gender; search?: string }) =>
    get<Member[]>(PATH, params),

  getById: (id: string) => get<Member>(`${PATH}/${id}`),

  create: (body: CreateMemberInput) => post<Member, CreateMemberInput>(PATH, body),

  update: (id: string, body: UpdateMemberInput) =>
    patch<Member, UpdateMemberInput>(`${PATH}/${id}`, body),

  delete: (id: string) => remove(`${PATH}/${id}`),
};