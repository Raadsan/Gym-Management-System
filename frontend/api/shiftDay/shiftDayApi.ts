import { get, post, remove } from "../http";
import type { ShiftDay, WeekDay } from "../types";

const PATH = "/shift-days";

export type CreateShiftDayInput = {
  shiftId: string;
  day: WeekDay;
};

export const shiftDayApi = {
  list: (params?: { shiftId?: string }) => get<ShiftDay[]>(PATH, params),

  getById: (id: string) => get<ShiftDay>(`${PATH}/${id}`),

  create: (body: CreateShiftDayInput) =>
    post<ShiftDay, CreateShiftDayInput>(PATH, body),

  delete: (id: string) => remove(`${PATH}/${id}`),
};