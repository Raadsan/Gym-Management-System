import {
  ATTENDANCE_TIMEZONE,
  calendarDate,
  chooseMembership,
  classifyMembership,
} from "../attendance/attendance.helpers.js";

export const ENROLLMENT_STATUS = Object.freeze({
  ENROLLED: "ENROLLED",
  NOT_ENROLLED: "NOT_ENROLLED",
});

export const AUTHORIZATION_STATUS = Object.freeze({
  ENABLED: "ENABLED",
  DISABLED: "DISABLED",
});

/**
 * Canonical user-facing biometric display status (API + UI).
 * Internal lifecycle labels (RESTORE_*, RESTORING, VERIFICATION_*) must never
 * be returned as biometricStatus — keep them out of this enum.
 */
export const BIOMETRIC_DISPLAY_STATUS = Object.freeze({
  ENROLLED: "ENROLLED",
  DISABLED: "DISABLED",
});

/**
 * True when deviceTemplateState confirms fingerprint presence on device.
 */
export function isDeviceTemplatePresent(deviceTemplateState) {
  const state = String(deviceTemplateState || "");
  return state === "ON_DEVICE" || state === "PRESENT";
}

/**
 * Canonical display: ENROLLED only when every gate passes; else DISABLED.
 * Never derives ENROLLED from membership or enrollmentStatus alone.
 */
export function deriveLifecycleAwareDisplayStatus({
  enrollmentStatus,
  authorizationStatus,
  deviceTemplateState = null,
  restoreRequiredUntilVerified = false,
  restoreFailed = false,
  membershipAuthorized = false,
} = {}) {
  if (enrollmentStatus !== ENROLLMENT_STATUS.ENROLLED) {
    return BIOMETRIC_DISPLAY_STATUS.DISABLED;
  }
  if (restoreFailed === true) {
    return BIOMETRIC_DISPLAY_STATUS.DISABLED;
  }
  if (restoreRequiredUntilVerified === true) {
    return BIOMETRIC_DISPLAY_STATUS.DISABLED;
  }
  if (!isDeviceTemplatePresent(deviceTemplateState)) {
    return BIOMETRIC_DISPLAY_STATUS.DISABLED;
  }
  if (authorizationStatus !== AUTHORIZATION_STATUS.ENABLED) {
    return BIOMETRIC_DISPLAY_STATUS.DISABLED;
  }
  if (membershipAuthorized === false) {
    return BIOMETRIC_DISPLAY_STATUS.DISABLED;
  }
  return BIOMETRIC_DISPLAY_STATUS.ENROLLED;
}

/**
 * Force any legacy/internal label to the two-state canonical display.
 */
export function toCanonicalBiometricDisplayStatus(status) {
  return status === BIOMETRIC_DISPLAY_STATUS.ENROLLED
    ? BIOMETRIC_DISPLAY_STATUS.ENROLLED
    : BIOMETRIC_DISPLAY_STATUS.DISABLED;
}

export function hasEnrolledTemplate(biometrics) {
  if (!Array.isArray(biometrics) || biometrics.length === 0) return false;
  return biometrics.some(
    (b) => b && b.enrollmentStatus !== ENROLLMENT_STATUS.NOT_ENROLLED
  );
}

export function hasActiveBiometricRegistration(biometrics) {
  if (!Array.isArray(biometrics) || biometrics.length === 0) return false;
  return biometrics.some(
    (b) =>
      b &&
      b.enrollmentStatus !== ENROLLMENT_STATUS.NOT_ENROLLED &&
      b.status === "ACTIVE"
  );
}

/**
 * @deprecated Prefer deriveLifecycleAwareDisplayStatus — kept for callers that
 * only have enrollment + authorization (maps non-enabled to DISABLED).
 */
export function deriveBiometricDisplayStatus(enrollmentStatus, authorizationStatus) {
  return deriveLifecycleAwareDisplayStatus({
    enrollmentStatus,
    authorizationStatus,
    deviceTemplateState: null,
    restoreRequiredUntilVerified: false,
    membershipAuthorized: authorizationStatus === AUTHORIZATION_STATUS.ENABLED,
  });
}

function normalizeMembershipForClassification(membership) {
  if (!membership) return null;
  if (Array.isArray(membership.payments)) return membership;
  if (membership.paidAmount != null) {
    return {
      ...membership,
      payments: [{ amount: membership.paidAmount }],
    };
  }
  return { ...membership, payments: [] };
}

function primaryEnrolledMapping(biometrics) {
  return (
    (biometrics || []).find(
      (b) => b && b.enrollmentStatus !== ENROLLMENT_STATUS.NOT_ENROLLED
    ) ||
    biometrics?.[0] ||
    null
  );
}

function collectLifecycleFlags(biometrics) {
  const primary = primaryEnrolledMapping(biometrics);
  const restoreHeld = (biometrics || []).some(
    (b) => b && b.restoreRequiredUntilVerified === true
  );
  const templateRemoved = (biometrics || []).some(
    (b) =>
      b &&
      b.enrollmentStatus !== ENROLLMENT_STATUS.NOT_ENROLLED &&
      String(b.deviceTemplateState || "") === "REMOVED"
  );
  const restoreFailed = (biometrics || []).some(
    (b) => b && b.restoreFailed === true
  );
  return {
    primary,
    restoreHeld,
    templateRemoved,
    restoreFailed,
    restoreRequiredUntilVerified: restoreHeld || templateRemoved,
    deviceTemplateState: primary?.deviceTemplateState ?? null,
  };
}

/**
 * Pure biometric status evaluation for a single membership record (used by
 * Membership table & membership detail views).
 *
 * Canonical biometricStatus is only ENROLLED | DISABLED.
 * Internal restore hold / deviceTemplateState remain on the payload for
 * enrollment affordances (do not re-enroll while restore pending).
 */
export function resolveMembershipBiometricStatus({
  membership,
  biometrics = [],
  at = new Date(),
  timeZone = ATTENDANCE_TIMEZONE,
}) {
  const enrolled = hasEnrolledTemplate(biometrics);
  const enrollmentStatus = enrolled
    ? ENROLLMENT_STATUS.ENROLLED
    : ENROLLMENT_STATUS.NOT_ENROLLED;

  if (!enrolled) {
    return {
      enrollmentStatus,
      authorizationStatus: AUTHORIZATION_STATUS.DISABLED,
      biometricStatus: BIOMETRIC_DISPLAY_STATUS.DISABLED,
      authorized: false,
      denialReason: "BIOMETRIC_NOT_REGISTERED",
      restoreRequiredUntilVerified: false,
      deviceTemplateState: null,
    };
  }

  if (!hasActiveBiometricRegistration(biometrics)) {
    return {
      enrollmentStatus,
      authorizationStatus: AUTHORIZATION_STATUS.DISABLED,
      biometricStatus: BIOMETRIC_DISPLAY_STATUS.DISABLED,
      authorized: false,
      denialReason: "BIOMETRIC_INACTIVE",
      restoreRequiredUntilVerified: false,
      deviceTemplateState: primaryEnrolledMapping(biometrics)?.deviceTemplateState ?? null,
    };
  }

  const flags = collectLifecycleFlags(biometrics);

  // Physical REMOVED / restore hold / failed restore — fail closed.
  if (flags.templateRemoved || flags.restoreHeld || flags.restoreFailed) {
    return {
      enrollmentStatus,
      authorizationStatus: AUTHORIZATION_STATUS.DISABLED,
      biometricStatus: BIOMETRIC_DISPLAY_STATUS.DISABLED,
      authorized: false,
      denialReason: flags.templateRemoved
        ? "DEVICE_TEMPLATE_REMOVED"
        : "BIOMETRIC_RESTORE_REQUIRED",
      restoreRequiredUntilVerified: flags.restoreRequiredUntilVerified,
      deviceTemplateState: flags.deviceTemplateState,
    };
  }

  const dbAuthDisabled = biometrics.some(
    (b) =>
      b &&
      b.enrollmentStatus !== ENROLLMENT_STATUS.NOT_ENROLLED &&
      b.authorizationStatus === AUTHORIZATION_STATUS.DISABLED
  );
  if (dbAuthDisabled) {
    return {
      enrollmentStatus,
      authorizationStatus: AUTHORIZATION_STATUS.DISABLED,
      biometricStatus: BIOMETRIC_DISPLAY_STATUS.DISABLED,
      authorized: false,
      denialReason: "BIOMETRIC_AUTH_DISABLED",
      restoreRequiredUntilVerified: false,
      deviceTemplateState: flags.deviceTemplateState,
    };
  }

  const normalized = normalizeMembershipForClassification(membership);
  if (!normalized) {
    return {
      enrollmentStatus,
      authorizationStatus: AUTHORIZATION_STATUS.DISABLED,
      biometricStatus: BIOMETRIC_DISPLAY_STATUS.DISABLED,
      authorized: false,
      denialReason: "MEMBERSHIP_NOT_FOUND",
      restoreRequiredUntilVerified: false,
      deviceTemplateState: flags.deviceTemplateState,
    };
  }

  const today = calendarDate(at, timeZone);
  const denialReason = classifyMembership(normalized, today, timeZone);
  const membershipAuthorized = denialReason == null;
  const authorizationStatus = membershipAuthorized
    ? AUTHORIZATION_STATUS.ENABLED
    : AUTHORIZATION_STATUS.DISABLED;

  return {
    enrollmentStatus,
    authorizationStatus,
    biometricStatus: deriveLifecycleAwareDisplayStatus({
      enrollmentStatus,
      authorizationStatus,
      deviceTemplateState: flags.deviceTemplateState,
      restoreRequiredUntilVerified: false,
      membershipAuthorized,
    }),
    authorized: membershipAuthorized && authorizationStatus === AUTHORIZATION_STATUS.ENABLED,
    denialReason,
    restoreRequiredUntilVerified: false,
    deviceTemplateState: flags.deviceTemplateState,
  };
}

/**
 * Pure biometric status evaluation across all of a member's memberships
 * (used by device authorization sync, member-biometric views, and enrollment).
 */
export function resolveMemberOverallBiometricStatus({
  memberships = [],
  biometrics = [],
  at = new Date(),
  timeZone = ATTENDANCE_TIMEZONE,
}) {
  const enrolled = hasEnrolledTemplate(biometrics);
  const enrollmentStatus = enrolled
    ? ENROLLMENT_STATUS.ENROLLED
    : ENROLLMENT_STATUS.NOT_ENROLLED;

  if (!enrolled) {
    return {
      enrollmentStatus,
      authorizationStatus: AUTHORIZATION_STATUS.DISABLED,
      biometricStatus: BIOMETRIC_DISPLAY_STATUS.DISABLED,
      authorized: false,
      denialReason: "BIOMETRIC_NOT_REGISTERED",
      membership: null,
      restoreRequiredUntilVerified: false,
      deviceTemplateState: null,
    };
  }

  if (!hasActiveBiometricRegistration(biometrics)) {
    return {
      enrollmentStatus,
      authorizationStatus: AUTHORIZATION_STATUS.DISABLED,
      biometricStatus: BIOMETRIC_DISPLAY_STATUS.DISABLED,
      authorized: false,
      denialReason: "BIOMETRIC_INACTIVE",
      membership: null,
      restoreRequiredUntilVerified: false,
      deviceTemplateState: primaryEnrolledMapping(biometrics)?.deviceTemplateState ?? null,
    };
  }

  const flags = collectLifecycleFlags(biometrics);
  if (flags.restoreHeld || flags.templateRemoved) {
    return {
      enrollmentStatus,
      authorizationStatus: AUTHORIZATION_STATUS.DISABLED,
      biometricStatus: BIOMETRIC_DISPLAY_STATUS.DISABLED,
      authorized: false,
      denialReason: flags.templateRemoved
        ? "DEVICE_TEMPLATE_REMOVED"
        : "BIOMETRIC_RESTORE_REQUIRED",
      membership: null,
      restoreRequiredUntilVerified: true,
      deviceTemplateState: flags.deviceTemplateState,
    };
  }

  const normalizedList = (memberships ?? [])
    .map(normalizeMembershipForClassification)
    .filter(Boolean);
  const chosen = chooseMembership(normalizedList, at, timeZone);
  const membershipAuthorized = chosen.denialReason == null;
  const authorizationStatus = membershipAuthorized
    ? AUTHORIZATION_STATUS.ENABLED
    : AUTHORIZATION_STATUS.DISABLED;

  return {
    enrollmentStatus,
    authorizationStatus,
    biometricStatus: deriveLifecycleAwareDisplayStatus({
      enrollmentStatus,
      authorizationStatus,
      deviceTemplateState: flags.deviceTemplateState,
      restoreRequiredUntilVerified: false,
      membershipAuthorized,
    }),
    authorized: membershipAuthorized,
    denialReason: chosen.denialReason,
    membership: chosen.membership ?? null,
    restoreRequiredUntilVerified: false,
    deviceTemplateState: flags.deviceTemplateState,
  };
}
