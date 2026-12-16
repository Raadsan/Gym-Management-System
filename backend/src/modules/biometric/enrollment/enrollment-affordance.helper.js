import { OPEN_RENEW_RESTORE_STATUSES } from "../lifecycle/lifecycle.auth-hold.js";
import { BIOMETRIC_DISPLAY_STATUS } from "../device-authorization/biometric-status.helper.js";

/** Open lifecycle statuses that block new enrollment. */
export const OPEN_LIFECYCLE_JOB_STATUSES = Object.freeze([
  ...OPEN_RENEW_RESTORE_STATUSES,
]);

export const ENROLLMENT_BLOCK_REASON = Object.freeze({
  MEMBERSHIP_INELIGIBLE: "MEMBERSHIP_INELIGIBLE",
  ALREADY_VERIFIED_ENROLLED: "ALREADY_VERIFIED_ENROLLED",
  MAPPING_EXISTS: "MAPPING_EXISTS",
  MAPPING_UNKNOWN_DEVICE_STATE: "MAPPING_UNKNOWN_DEVICE_STATE",
  RESTORE_HOLD: "RESTORE_HOLD",
  TEMPLATE_REMOVED: "TEMPLATE_REMOVED",
  LIFECYCLE_JOB_OPEN: "LIFECYCLE_JOB_OPEN",
});

function isPresentState(state) {
  const s = String(state || "");
  return s === "ON_DEVICE" || s === "PRESENT";
}

function isUnknownOrNullState(state) {
  if (state == null || state === "") return true;
  return String(state) === "UNKNOWN";
}

/**
 * Pure enrollment affordance gate.
 * UNKNOWN/null never means physically absent — blocks duplicate enrollment.
 *
 * @returns {{ canEnroll: boolean, reason: string|null }}
 */
export function evaluateEnrollmentAffordance({
  membershipEligible = false,
  biometricStatus = BIOMETRIC_DISPLAY_STATUS.DISABLED,
  biometrics = [],
  openLifecycleJobs = [],
} = {}) {
  if (!membershipEligible) {
    return {
      canEnroll: false,
      reason: ENROLLMENT_BLOCK_REASON.MEMBERSHIP_INELIGIBLE,
    };
  }

  const openJobs = (openLifecycleJobs || []).filter((j) =>
    OPEN_LIFECYCLE_JOB_STATUSES.includes(String(j?.status || ""))
  );
  if (openJobs.length > 0) {
    return {
      canEnroll: false,
      reason: ENROLLMENT_BLOCK_REASON.LIFECYCLE_JOB_OPEN,
    };
  }

  if (biometricStatus === BIOMETRIC_DISPLAY_STATUS.ENROLLED) {
    return {
      canEnroll: false,
      reason: ENROLLMENT_BLOCK_REASON.ALREADY_VERIFIED_ENROLLED,
    };
  }

  const mappings = (biometrics || []).filter(Boolean);
  for (const row of mappings) {
    if (row.restoreRequiredUntilVerified === true) {
      return {
        canEnroll: false,
        reason: ENROLLMENT_BLOCK_REASON.RESTORE_HOLD,
      };
    }
    if (String(row.deviceTemplateState || "") === "REMOVED") {
      return {
        canEnroll: false,
        reason: ENROLLMENT_BLOCK_REASON.TEMPLATE_REMOVED,
      };
    }
  }

  const enrolledMappings = mappings.filter(
    (row) => row.enrollmentStatus && row.enrollmentStatus !== "NOT_ENROLLED"
  );

  for (const row of enrolledMappings) {
    if (isUnknownOrNullState(row.deviceTemplateState)) {
      return {
        canEnroll: false,
        reason: ENROLLMENT_BLOCK_REASON.MAPPING_UNKNOWN_DEVICE_STATE,
      };
    }
    if (isPresentState(row.deviceTemplateState)) {
      // Template may already be on device — never start a second enrollment.
      return {
        canEnroll: false,
        reason: ENROLLMENT_BLOCK_REASON.MAPPING_EXISTS,
      };
    }
    // Any other non-NOT_ENROLLED mapping still blocks re-enrollment.
    return {
      canEnroll: false,
      reason: ENROLLMENT_BLOCK_REASON.MAPPING_EXISTS,
    };
  }

  // Also block if a biometric row exists without NOT_ENROLLED (defensive).
  if (enrolledMappings.length > 0) {
    return {
      canEnroll: false,
      reason: ENROLLMENT_BLOCK_REASON.MAPPING_EXISTS,
    };
  }

  return { canEnroll: true, reason: null };
}

/**
 * User-facing messages for block reasons (enrollment API errors / UI titles).
 */
export function enrollmentBlockMessage(reason) {
  switch (reason) {
    case ENROLLMENT_BLOCK_REASON.MEMBERSHIP_INELIGIBLE:
      return "Membership must be active and fully paid before enrollment";
    case ENROLLMENT_BLOCK_REASON.ALREADY_VERIFIED_ENROLLED:
      return "Fingerprint is already enrolled and verified";
    case ENROLLMENT_BLOCK_REASON.MAPPING_EXISTS:
      return "A fingerprint mapping already exists for this member";
    case ENROLLMENT_BLOCK_REASON.MAPPING_UNKNOWN_DEVICE_STATE:
      return "Existing mapping device state is unknown — verification required before enrollment";
    case ENROLLMENT_BLOCK_REASON.RESTORE_HOLD:
      return "Fingerprint restore is required — do not re-enroll";
    case ENROLLMENT_BLOCK_REASON.TEMPLATE_REMOVED:
      return "Fingerprint was removed from the device — restore from backup instead of re-enrolling";
    case ENROLLMENT_BLOCK_REASON.LIFECYCLE_JOB_OPEN:
      return "A biometric lifecycle job is pending — enrollment is blocked";
    default:
      return "Fingerprint enrollment is not available";
  }
}
