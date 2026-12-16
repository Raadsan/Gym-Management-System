import { get, post } from "../http";
import type { PermissionSummary, RolePermissionRow } from "../types";

const PATH = "/role-permissions";

export type PermissionFlags = {
  menuId: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
};

export const rolePermissionApi = {
  summary: () => get<PermissionSummary[]>(`${PATH}/summary`),
  list: (roleId: string) =>
    get<RolePermissionRow[]>(PATH, { roleId }),
  save: (roleId: string, permissions: PermissionFlags[]) =>
    post<{ count: number }, { roleId: string; permissions: PermissionFlags[] }>(
      `${PATH}/bulk`,
      { roleId, permissions }
    ),
};
