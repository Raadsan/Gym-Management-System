import { OPEN_LIFECYCLE_JOB_STATUSES } from "../enrollment/enrollment-affordance.helper.js";

/**
 * Fail-closed biometric presence / lifecycle gates for attendance.
 * UNKNOWN/null is never treated as ON_DEVICE.
 * enrollmentStatus alone never authorizes.
 */

export function isDeviceTemplateOnDevice(deviceTemplateState) {
  const state = String(deviceTemplateState || "");
  return state === "ON_DEVICE" || state === "PRESENT";
}

/**
 * Pure gate over a MemberBiometric-like row (+ optional open lifecycle jobs).
 * Membership/payment are evaluated separately via chooseMembership.
 *
 * @returns {{ allowed: boolean, denialReason: string|null }}
 */
export function evaluateBiometricAttendanceGates({
  registration = null,
  openLifecycleJobs = [],
} = {}) {
  if (!registration) {
    return { allowed: false, denialReason: "BIOMETRIC_NOT_REGISTERED" };
  }
  if (registration.status !== "ACTIVE") {
    return { allowed: false, denialReason: "BIOMETRIC_INACTIVE" };
  }
  // Explicit DISABLED only; null/undefined follows schema @default(ENABLED).
  if (registration.authorizationStatus === "DISABLED") {
    return { allowed: false, denialReason: "AUTHORIZATION_DISABLED" };
  }
  if (
    registration.authorizationStatus != null &&
    registration.authorizationStatus !== "ENABLED"
  ) {
    return { allowed: false, denialReason: "AUTHORIZATION_DISABLED" };
  }
  if (registration.enrollmentStatus === "NOT_ENROLLED") {
    return { allowed: false, denialReason: "BIOMETRIC_NOT_REGISTERED" };
  }
  if (registration.restoreRequiredUntilVerified === true) {
    return { allowed: false, denialReason: "BIOMETRIC_RESTORE_REQUIRED" };
  }
  if (String(registration.deviceTemplateState || "") === "REMOVED") {
    return { allowed: false, denialReason: "BIOMETRIC_TEMPLATE_REMOVED" };
  }
  if (!isDeviceTemplateOnDevice(registration.deviceTemplateState)) {
    return { allowed: false, denialReason: "BIOMETRIC_TEMPLATE_UNVERIFIED" };
  }

  const open = (openLifecycleJobs || []).filter((j) =>
    OPEN_LIFECYCLE_JOB_STATUSES.includes(String(j?.status || ""))
  );
  if (open.length > 0) {
    return { allowed: false, denialReason: "LIFECYCLE_JOB_BLOCKING" };
  }

  return { allowed: true, denialReason: null };
}
