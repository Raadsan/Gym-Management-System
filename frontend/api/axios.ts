import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import type { ApiError } from "./types";

const baseURL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://127.0.0.1:5000/api";

export const api = axios.create({
  baseURL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 30_000,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("accessToken");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiError>) => {
    const message =
      error.response?.data?.message ??
      error.message ??
      "Request failed";

    return Promise.reject(
      Object.assign(new Error(message), {
        status: error.response?.status,
        details: error.response?.data?.details,
        original: error,
      })
    );
  }
);

export async function healthCheck() {
  const root = baseURL.replace(/\/api$/, "");
  const { data } = await axios.get<{ ok: boolean; service: string }>(
    `${root}/health`
  );
  return data;
}

export async function dbCheck() {
  const root = baseURL.replace(/\/api$/, "");
  const { data } = await axios.get(`${root}/api/db-check`);
  return data;
}