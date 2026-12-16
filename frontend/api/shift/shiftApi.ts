import { get, patch, post, put, remove } from "../http";
import type { Gender, RecordStatus, Shift, WeekDay } from "../types";

const PATH = "/shifts";

export type CreateShiftInput = {
  name: string;
  gender: Gender;
  startTime: string;
  endTime: string;
  description?: string;
  status?: RecordStatus;
  workingDays?: WeekDay[];
};

export type UpdateShiftInput = Partial<CreateShiftInput> & {
  description?: string | null;
};

export const shiftApi = {
  list: (params?: { status?: RecordStatus; gender?: Gender }) =>
    get<Shift[]>(PATH, params),

  getById: (id: string) => get<Shift>(`${PATH}/${id}`),

  create: (body: CreateShiftInput) => post<Shift, CreateShiftInput>(PATH, body),

  update: (id: string, body: UpdateShiftInput) =>
    patch<Shift, UpdateShiftInput>(`${PATH}/${id}`, body),

  delete: (id: string) => remove(`${PATH}/${id}`),

  setStatus: (id: string, status: RecordStatus) =>
    patch<Shift, { status: RecordStatus }>(`${PATH}/${id}/status`, { status }),

  listDays: (shiftId: string) => get<Shift["workingDays"]>(`${PATH}/${shiftId}/days`),

  replaceDays: (shiftId: string, workingDays: WeekDay[]) =>
    put<Shift, { workingDays: WeekDay[] }>(`${PATH}/${shiftId}/days`, {
      workingDays,
    }),
};