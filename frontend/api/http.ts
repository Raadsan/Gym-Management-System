import { api } from "./axios";
import type { ApiMessage, ApiSuccess } from "./types";

export async function get<T>(url: string, params?: Record<string, unknown>) {
  const { data } = await api.get<ApiSuccess<T>>(url, { params });
  return data.data;
}

export async function post<T, B = unknown>(url: string, body: B) {
  const { data } = await api.post<ApiSuccess<T>>(url, body);
  return data.data;
}

export async function patch<T, B = unknown>(url: string, body: B) {
  const { data } = await api.patch<ApiSuccess<T>>(url, body);
  return data.data;
}

export async function put<T, B = unknown>(url: string, body: B) {
  const { data } = await api.put<ApiSuccess<T>>(url, body);
  return data.data;
}

export async function remove(url: string) {
  const { data } = await api.delete<ApiMessage>(url);
  return data.message;
}