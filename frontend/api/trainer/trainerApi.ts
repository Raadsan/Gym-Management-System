import { api } from "../axios";
import { get, patch, post, put, remove } from "../http";
import type {
  Gender,
  RecordStatus,
  Trainer,
  TrainerListMeta,
  TrainerStats,
} from "../types";

const PATH = "/trainers";

export type TrainerListParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  gender?: Gender;
  trainingTypeId?: string;
  shiftId?: string;
  branchId?: string;
  status?: RecordStatus;
};

export type CreateTrainerInput = {
  fullName: string;
  phone: string;
  gender: Gender;
  branchId: string;
  shiftIds: string[];
  salary: string | number;
  status?: RecordStatus;
};

export type UpdateTrainerInput = Partial<CreateTrainerInput>;

export const trainerApi = {
  stats: () => get<TrainerStats>(`${PATH}/stats`),

  list: async (params?: TrainerListParams) => {
    const { data } = await api.get<{
      ok: true;
      data: Trainer[];
      meta: TrainerListMeta;
    }>(PATH, { params });
    return { items: data.data, meta: data.meta };
  },

  getById: (id: string) => get<Trainer>(`${PATH}/${id}`),

  create: (body: CreateTrainerInput) =>
    post<Trainer, CreateTrainerInput>(PATH, body),

  update: (id: string, body: UpdateTrainerInput) =>
    put<Trainer, UpdateTrainerInput>(`${PATH}/${id}`, body),

  changeShift: (id: string, shiftIds: string[]) =>
    patch<Trainer, { shiftIds: string[] }>(`${PATH}/${id}/shift`, { shiftIds }),

  setStatus: (id: string, status: RecordStatus) =>
    patch<Trainer, { status: RecordStatus }>(`${PATH}/${id}/status`, { status }),

  delete: (id: string) => remove(`${PATH}/${id}`),
};