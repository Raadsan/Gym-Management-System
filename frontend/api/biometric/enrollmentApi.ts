import type {
  BiometricAuthorizationStatus,
  BiometricDisplayStatus,
  BiometricEnrollmentStatus,
  RecordStatus,
} from "../types";

export type EnrollmentState =
  | "connecting"
  | "waiting_for_finger"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export type EnrollmentSession = {
  sessionId: string;
  memberId: string;
  deviceId: string | null;
  state: EnrollmentState;
  message: string;
  deviceUserId: string | null;
  fingerIndex: number | null;
  enrolledAt: string | null;
  error: string | null;
};

export type MemberEnrollment = {
  memberId: string;
  memberCode: string;
  fullName: string;
  enrolled: boolean;
  enrollmentStatus?: BiometricEnrollmentStatus;
  authorizationStatus?: BiometricAuthorizationStatus;
  biometricStatus?: BiometricDisplayStatus;
  deviceUserId: string | null;
  enrolledAt: string | null;
  status: RecordStatus | null;
  device: { id: string; name: string } | null;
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

export const enrollmentApi = {
  member: (memberId: string) =>
    request<MemberEnrollment>(`/api/biometric/enrollment/member/${memberId}`),
  start: (memberId: string) =>
    request<EnrollmentSession>("/api/biometric/enrollment", {
      method: "POST",
      body: JSON.stringify({ memberId }),
    }),
  status: (sessionId: string) =>
    request<EnrollmentSession>(`/api/biometric/enrollment/${sessionId}`),
  cancel: (sessionId: string) =>
    request<EnrollmentSession>(`/api/biometric/enrollment/${sessionId}/cancel`, {
      method: "POST",
    }),
};
