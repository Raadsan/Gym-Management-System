import type { EnrollmentState } from "./enrollmentApi";

export type TrainerAvailableDevice = {
  id: string;
  name: string;
  serialNumber: string;
  deviceModel: string;
  branchId: string;
  status: string;
  connectionMode: string;
  connectionStatus: string;
  ipAddress: string | null;
  port: number;
  branch?: { id: string; branchName: string };
};

export type TrainerEnrollmentSession = {
  sessionId: string;
  kind: "trainer";
  trainerId: string;
  deviceId: string | null;
  state: EnrollmentState;
  message: string;
  deviceUserId: string | null;
  fingerIndex: number | null;
  enrolledAt: string | null;
  error: string | null;
};

export type TrainerEnrollmentStatus = {
  trainerId: string;
  trainerCode: string;
  fullName: string;
  status: string;
  enrolled: boolean;
  biometricStatus: "ENROLLED" | "DISABLED" | "NOT_ENROLLED";
  canEnrollFingerprint: boolean;
  device?: { id: string; name: string; serialNumber: string } | null;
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

export const trainerBiometricApi = {
  availableDevices: (params?: { trainerId?: string; branchId?: string }) => {
    const query = new URLSearchParams();
    if (params?.trainerId) query.set("trainerId", params.trainerId);
    if (params?.branchId) query.set("branchId", params.branchId);
    const qs = query.toString();
    return request<TrainerAvailableDevice[]>(
      `/api/biometric/trainer-biometric/available-devices${qs ? `?${qs}` : ""}`
    );
  },

  trainerStatus: (trainerId: string) =>
    request<TrainerEnrollmentStatus>(
      `/api/biometric/trainer-enrollment/trainer/${trainerId}`
    ),

  startEnrollment: (trainerId: string, deviceId?: string) =>
    request<TrainerEnrollmentSession>("/api/biometric/trainer-enrollment", {
      method: "POST",
      body: JSON.stringify(
        deviceId ? { trainerId, deviceId } : { trainerId }
      ),
    }),

  enrollmentStatus: (sessionId: string) =>
    request<TrainerEnrollmentSession>(
      `/api/biometric/trainer-enrollment/${sessionId}`
    ),

  cancelEnrollment: (sessionId: string) =>
    request<TrainerEnrollmentSession>(
      `/api/biometric/trainer-enrollment/${sessionId}/cancel`,
      { method: "POST" }
    ),
};
