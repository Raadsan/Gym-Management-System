import type {
  BiometricAuthorizationStatus,
  BiometricEnrollmentStatus,
  RecordStatus,
} from "../types";

export type MemberBiometricRegistration = {
  id: string;
  memberId: string;
  deviceId: string;
  deviceUserId: string;
  enrolledAt: string;
  status: RecordStatus;
  enrollmentStatus?: BiometricEnrollmentStatus;
  authorizationStatus?: BiometricAuthorizationStatus;
  createdAt: string;
  updatedAt: string;
  deviceUserVerified?: boolean;
  verificationNote?: string | null;
  member: {
    id: string;
    memberCode: string;
    fullName: string;
    phone: string;
    gender: string;
    branchId: string;
    branch?: { id: string; branchName: string; branchCode: string };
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

export type BiometricListMeta = {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type RegistrationStats = {
  total: number;
  active: number;
  inactive: number;
  registeredMembers: number;
};

export type AvailableMember = {
  id: string;
  memberCode: string;
  fullName: string;
  phone: string;
  gender: string;
  branchId: string;
};

export type AvailableDevice = {
  id: string;
  name: string;
  serialNumber: string;
  deviceModel: string;
  branchId: string;
  connectionMode: string;
  connectionStatus: string;
  ipAddress: string | null;
  port: number;
  branch?: { id: string; branchName: string };
};

export type DeviceUserOption = {
  uid: number | null;
  userId: string;
  name: string;
  role: number | null;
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

export const memberBiometricApi = {
  stats: () => request<RegistrationStats>("/api/biometric/member-biometric/stats"),
  list: async (params: Record<string, string | number>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== "" && value != null) query.set(key, String(value));
    }
    const response = await fetch(`/api/biometric/member-biometric?${query}`, {
      credentials: "include",
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message || "Request failed");
    return {
      items: body.data as MemberBiometricRegistration[],
      meta: body.meta as BiometricListMeta,
    };
  },
  get: (id: string) =>
    request<MemberBiometricRegistration>(`/api/biometric/member-biometric/${id}`),
  availableMembers: async (params: Record<string, string | number>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) query.set(key, String(value));
    const response = await fetch(`/api/biometric/members/available?${query}`, {
      credentials: "include",
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message || "Request failed");
    return body.data as AvailableMember[];
  },
  availableDevices: (branchId?: string) => {
    const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
    return request<AvailableDevice[]>(`/api/biometric/available-devices${query}`);
  },
  deviceUsers: (deviceId: string) =>
    request<{
      verified: boolean;
      users: DeviceUserOption[];
      note: string | null;
      libraryMethod?: string;
    }>(`/api/biometric/member-biometric/device-users/${deviceId}`),
  update: (id: string, data: { deviceUserId?: string; status?: RecordStatus }) =>
    request<MemberBiometricRegistration>(`/api/biometric/member-biometric/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  updateStatus: (id: string, status: RecordStatus) =>
    request<MemberBiometricRegistration>(`/api/biometric/member-biometric/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  remove: (id: string) =>
    request<undefined>(`/api/biometric/member-biometric/${id}`, { method: "DELETE" }),
};
