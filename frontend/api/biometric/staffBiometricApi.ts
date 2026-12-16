import type { RecordStatus } from "../types";
import type { EnrollmentState } from "./enrollmentApi";

export type StaffBiometricRegistration = {
  id: string;
  userId: string;
  deviceId: string;
  deviceUserId: string;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    username: string | null;
    status: RecordStatus;
    role: { id: string; name: string; status: RecordStatus };
  };
  device: {
    id: string;
    name: string;
    serialNumber: string;
    deviceModel: string;
    ipAddress: string | null;
    port: number;
    connectionMode: string;
    connectionStatus: string;
    status: RecordStatus;
    branchId: string;
    branch?: { id: string; branchName: string; branchCode: string };
  };
};

export type StaffBiometricStats = {
  total: number;
  active: number;
  inactive: number;
  registeredUsers: number;
};

export type EligibleStaffUser = {
  id: string;
  fullName: string;
  email: string;
  username: string | null;
  status: RecordStatus;
  role: { id: string; name: string; status: RecordStatus };
};

export type StaffAvailableDevice = {
  id: string;
  name: string;
  serialNumber: string;
  deviceModel: string;
  branchId: string;
  status: RecordStatus;
  connectionMode: string;
  connectionStatus: string;
  ipAddress: string | null;
  port: number;
  branch?: { id: string; branchName: string };
};

export type StaffEnrollmentSession = {
  sessionId: string;
  kind: "staff";
  userId: string;
  deviceId: string | null;
  state: EnrollmentState;
  message: string;
  deviceUserId: string | null;
  fingerIndex: number | null;
  enrolledAt: string | null;
  error: string | null;
};

export type StaffListMeta = {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
    ...init,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.ok === false) {
    throw new Error(body?.message || "Request failed");
  }
  return body.data as T;
}

export const staffBiometricApi = {
  stats: () => request<StaffBiometricStats>("/api/biometric/staff-biometric/stats"),
  list: async (params: Record<string, string | number>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== "" && value != null) query.set(key, String(value));
    }
    const response = await fetch(`/api/biometric/staff-biometric?${query}`, {
      credentials: "include",
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message || "Request failed");
    return {
      items: body.data as StaffBiometricRegistration[],
      meta: body.meta as StaffListMeta,
    };
  },
  get: (id: string) =>
    request<StaffBiometricRegistration>(`/api/biometric/staff-biometric/${id}`),
  availableStaff: async (params: Record<string, string | number> = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== "" && value != null) query.set(key, String(value));
    }
    const response = await fetch(
      `/api/biometric/staff-biometric/available-staff?${query}`,
      { credentials: "include" }
    );
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message || "Request failed");
    return {
      items: body.data as EligibleStaffUser[],
      meta: body.meta as StaffListMeta,
    };
  },
  availableDevices: (branchId?: string) => {
    const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
    return request<StaffAvailableDevice[]>(
      `/api/biometric/staff-biometric/available-devices${query}`
    );
  },
  updateStatus: (id: string, status: RecordStatus) =>
    request<StaffBiometricRegistration>(`/api/biometric/staff-biometric/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  startEnrollment: (userId: string, deviceId: string) =>
    request<StaffEnrollmentSession>("/api/biometric/staff-enrollment", {
      method: "POST",
      body: JSON.stringify({ userId, deviceId }),
    }),
  enrollmentStatus: (sessionId: string) =>
    request<StaffEnrollmentSession>(`/api/biometric/staff-enrollment/${sessionId}`),
  cancelEnrollment: (sessionId: string) =>
    request<StaffEnrollmentSession>(`/api/biometric/staff-enrollment/${sessionId}/cancel`, {
      method: "POST",
    }),
};
