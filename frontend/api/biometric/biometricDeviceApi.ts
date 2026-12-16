import type { RecordStatus } from "../types";

export type DeviceConnectionMode = "TCP" | "ADMS";
export type DeviceConnectionStatus = "ONLINE" | "OFFLINE" | "UNKNOWN";

export type BiometricDevice = {
  id: string;
  name: string;
  serialNumber: string;
  deviceModel: string;
  branchId: string;
  connectionMode: DeviceConnectionMode;
  ipAddress: string | null;
  port: number;
  status: RecordStatus;
  connectionStatus: DeviceConnectionStatus;
  lastSeenAt: string | null;
  lastSyncAt?: string | null;
  lastSuccessfulSyncAt?: string | null;
  lastSyncStatus?: string | null;
  lastSyncError?: string | null;
  lastSyncRetrieved?: number;
  lastSyncProcessed?: number;
  lastSyncDuplicates?: number;
  lastSyncAllowed?: number;
  lastSyncDenied?: number;
  createdAt: string;
  updatedAt: string;
  branch?: {
    id: string;
    branchCode: string;
    branchName: string;
    status: RecordStatus;
  };
};

export type DeviceListMeta = {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type DeviceStats = {
  total: number;
  online: number;
  offline: number;
  inactive: number;
};

export type DeviceInput = {
  name: string;
  serialNumber: string;
  deviceModel: string;
  branchId: string;
  connectionMode: DeviceConnectionMode;
  ipAddress?: string | null;
  port?: number;
};

export type DeviceTestResult = {
  success: boolean;
  connectionStatus: string;
  connectionType: string | null;
  userCounts: number | null;
  logCounts: number | null;
  logCapacity: number | null;
  lastSeenAt: string | null;
  error: string | null;
};

export type DeviceLiveStatus = {
  connectionStatus: DeviceConnectionStatus;
  isOnline: boolean;
  lastSeenAt: string | null;
  lastError: string | null;
  checkedAt: string;
  info: { userCounts: number; logCounts: number; logCapacity: number } | null;
};

export type DeviceLiveInfo = {
  userCounts: number | null;
  logCounts: number | null;
  logCapacity: number | null;
  connectionType: string | null;
  ipAddress: string | null;
  serialNumber: string;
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
    throw new Error(body?.message || body?.data?.error || "Request failed");
  }
  return body.data as T;
}

export const biometricDeviceApi = {
  stats: () => request<DeviceStats>("/api/biometric/devices/stats"),
  list: (params: Record<string, string | number>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== "" && value != null) query.set(key, String(value));
    }
    return fetch(`/api/biometric/devices?${query.toString()}`, {
      credentials: "include",
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body?.message || "Request failed");
      return {
        items: body.data as BiometricDevice[],
        meta: body.meta as DeviceListMeta,
      };
    });
  },
  get: (id: string) => request<BiometricDevice>(`/api/biometric/devices/${id}`),
  create: (data: DeviceInput) =>
    request<BiometricDevice>("/api/biometric/devices", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  update: (id: string, data: Partial<DeviceInput> & { status?: RecordStatus }) =>
    request<BiometricDevice>(`/api/biometric/devices/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  updateStatus: (id: string, status: RecordStatus) =>
    request<BiometricDevice>(`/api/biometric/devices/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  remove: (id: string) =>
    request<undefined>(`/api/biometric/devices/${id}`, { method: "DELETE" }),
  testConnection: (id: string) =>
    request<DeviceTestResult>(`/api/biometric/devices/${id}/test-connection`, {
      method: "POST",
    }),
  status: (id: string) =>
    request<DeviceLiveStatus>(`/api/biometric/devices/${id}/status`),
  info: (id: string) => request<DeviceLiveInfo>(`/api/biometric/devices/${id}/info`),
};
