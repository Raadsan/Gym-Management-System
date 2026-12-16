import { get, patch, post, remove } from "../http";
import type { RecordStatus, TrainingType } from "../types";

const PATH = "/training-types";

export type CreateTrainingTypeInput = {
  name: string;
  slug?: string;
  description?: string;
  status?: RecordStatus;
};

export type UpdateTrainingTypeInput = Partial<CreateTrainingTypeInput> & {
  description?: string | null;
};

export const trainingTypeApi = {
  list: (params?: { status?: RecordStatus }) =>
    get<TrainingType[]>(PATH, params),

  getById: (id: string) => get<TrainingType>(`${PATH}/${id}`),

  create: (body: CreateTrainingTypeInput) =>
    post<TrainingType, CreateTrainingTypeInput>(PATH, body),

  update: (id: string, body: UpdateTrainingTypeInput) =>
    patch<TrainingType, UpdateTrainingTypeInput>(`${PATH}/${id}`, body),

  delete: (id: string) => remove(`${PATH}/${id}`),

  setStatus: (id: string, status: RecordStatus) =>
    patch<TrainingType, { status: RecordStatus }>(`${PATH}/${id}/status`, {
      status,
    }),
};