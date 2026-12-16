import { get, put, post, remove } from "../http";
import type { GymMenu } from "../types";

const PATH = "/menus";

export type MenuInput = {
  title: string;
  url?: string | null;
  icon?: string | null;
  order?: number;
  parentId?: string | null;
};

export const menuApi = {
  list: (params?: { tree?: string; roleId?: string }) =>
    get<GymMenu[]>(PATH, params),
  getById: (id: string) => get<GymMenu>(`${PATH}/${id}`),
  create: (body: MenuInput) => post<GymMenu, MenuInput>(PATH, body),
  update: (id: string, body: MenuInput) =>
    put<GymMenu, MenuInput>(`${PATH}/${id}`, body),
  delete: (id: string) => remove(`${PATH}/${id}`),
  seedDefaults: () => post<{ seeded: boolean }, Record<string, never>>(`${PATH}/seed-defaults`, {}),
};
