import { api } from "../axios";
import { get, patch, post, put, remove } from "../http";
import type {
  Employee,
  EmployeeListMeta,
  EmployeePosition,
  EmployeeStats,
  Gender,
  RecordStatus,
} from "../types";

const PATH = "/employees";

export type EmployeeListParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  gender?: Gender;
  position?: EmployeePosition;
  shiftId?: string;
  branchId?: string;
  status?: RecordStatus;
};

export type CreateEmployeeInput = {
  fullName: string;
  phone: string;
  gender: Gender;
  address?: string | null;
  position: EmployeePosition;
  hireDate: string;
  shiftIds: string[];
  branchId: string;
  salary: string | number;
  salaryEffectiveDate: string;
  status?: RecordStatus;
};

export type UpdateEmployeeInput = Partial<
  Omit<CreateEmployeeInput, "salary" | "salaryEffectiveDate">
>;

export type UpdateEmployeeSalaryInput = {
  salary: string | number;
  salaryEffectiveDate: string;
};

export const employeeApi = {
  stats: () => get<EmployeeStats>(`${PATH}/stats`),

  list: async (params?: EmployeeListParams) => {
    const { data } = await api.get<{
      ok: true;
      data: Employee[];
      meta: EmployeeListMeta;
    }>(PATH, { params });
    return { items: data.data, meta: data.meta };
  },

  getById: (id: string) => get<Employee>(`${PATH}/${id}`),

  create: (body: CreateEmployeeInput) =>
    post<Employee, CreateEmployeeInput>(PATH, body),

  update: (id: string, body: UpdateEmployeeInput) =>
    put<Employee, UpdateEmployeeInput>(`${PATH}/${id}`, body),

  updateSalary: (id: string, body: UpdateEmployeeSalaryInput) =>
    patch<Employee, UpdateEmployeeSalaryInput>(`${PATH}/${id}/salary`, body),

  setStatus: (id: string, status: RecordStatus) =>
    patch<Employee, { status: RecordStatus }>(`${PATH}/${id}/status`, { status }),

  delete: (id: string) => remove(`${PATH}/${id}`),
};