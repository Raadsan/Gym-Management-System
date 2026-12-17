/**
 * Phase 8K — pure renew → RENEW_RESTORE eligibility (fail-closed).
 * Used by enqueueRenewRestoreJobs; does not touch DB/hardware.
 */
import { getProductionApplyHoldMappingIds } from "./lifecycle.hardware-allowlist.js";
import {
  backupIdentityMatches,
  isRestorableBackup,
  isStaffMapping,
  isVerifiedBackup,
} from "./lifecycle.orchestration.js";
import { OPEN_RENEW_RESTORE_STATUSES } from "./lifecycle.auth-hold.js";
import { paymentStatus, sumPayments } from "../../../utils/membershipCalcs.js";
import { calendarDate } from "../attendance/attendance.helpers.js";

export const RENEW_RESTORE_BLOCK = Object.freeze({
  LIFECYCLE_DISABLED: "LIFECYCLE_DISABLED",
  PAYMENT_INCOMPLETE: "PAYMENT_INCOMPLETE",
  PAYMENT_FAILED: "PAYMENT_FAILED",
  MEMBERSHIP_NOT_ACTIVE: "MEMBERSHIP_NOT_ACTIVE",
  MEMBERSHIP_INVALID: "MEMBERSHIP_INVALID",
  STAFF_FORBIDDEN: "STAFF_FORBIDDEN",
  NOT_ENROLLED: "NOT_ENROLLED",
  NO_BACKUP: "NO_BACKUP",
  BACKUP_INVALID: "BACKUP_INVALID",
  BACKUP_IDENTITY_MISMATCH: "BACKUP_IDENTITY_MISMATCH",
  APPLY_HOLD: "APPLY_HOLD",
  OPEN_LIFECYCLE_JOB: "OPEN_LIFECYCLE_JOB",
  DEVICE_OFFLINE: "DEVICE_OFFLINE",
  DEVICE_INACTIVE: "DEVICE_INACTIVE",
  MAPPING_UNKNOWN_STATE: "MAPPING_UNKNOWN_STATE",
  ALREADY_VERIFIED_ON_DEVICE: "ALREADY_VERIFIED_ON_DEVICE",
  CRYPTO_KEY_UNAVAILABLE: "CRYPTO_KEY_UNAVAILABLE",
});

export function membershipFullyPaidForRenew(membership) {
  if (!membership) return false;
  const paid = sumPayments(membership.payments);
  return paymentStatus(membership.totalAmount, paid) === "PAID";
}

export function membershipActiveValidNow(membership, at = new Date()) {
  if (!membership) return false;
  if (membership.status !== "ACTIVE") return false;
  const today = calendarDate(at);
  const start = calendarDate(membership.startDate);
  const expiry = calendarDate(membership.expiryDate);
  if (today < start || today > expiry) return false;
  return true;
}

function isOnDevice(mapping) {
  const state = String(mapping?.deviceTemplateState || "");
  return state === "ON_DEVICE" || state === "PRESENT";
}

function isUnknownState(mapping) {
  if (mapping?.deviceTemplateState == null || mapping.deviceTemplateState === "") {
    return true;
  }
  return String(mapping.deviceTemplateState) === "UNKNOWN";
}

/**
 * Membership-level gates before per-mapping restore enqueue.
 */
export function evaluateRenewRestoreMembershipGates({
  renewedMembership = null,
  lifecycleEnabled = false,
  at = new Date(),
  paymentFailed = false,
} = {}) {
  if (!lifecycleEnabled) {
    return { allowed: false, reason: RENEW_RESTORE_BLOCK.LIFECYCLE_DISABLED };
  }
  if (paymentFailed === true) {
    return { allowed: false, reason: RENEW_RESTORE_BLOCK.PAYMENT_FAILED };
  }
  if (!renewedMembership || renewedMembership.status !== "ACTIVE") {
    return { allowed: false, reason: RENEW_RESTORE_BLOCK.MEMBERSHIP_NOT_ACTIVE };
  }
  if (!membershipFullyPaidForRenew(renewedMembership)) {
    return { allowed: false, reason: RENEW_RESTORE_BLOCK.PAYMENT_INCOMPLETE };
  }
  if (!membershipActiveValidNow(renewedMembership, at)) {
    return { allowed: false, reason: RENEW_RESTORE_BLOCK.MEMBERSHIP_INVALID };
  }
  return { allowed: true, reason: null };
}

/**
 * Per-mapping restore eligibility (after membership gates pass).
 *
 * @returns {{ eligible: boolean, reason: string|null, needsRestore: boolean }}
 */
export function evaluateRenewRestoreMappingEligibility({
  mapping = null,
  backup = null,
  device = null,
  applyHold = false,
  hasOpenLifecycleJob = false,
  cryptoKeyAvailable = null,
  env = process.env,
} = {}) {
  if (!mapping) {
    return { eligible: false, reason: RENEW_RESTORE_BLOCK.NOT_ENROLLED, needsRestore: false };
  }
  if (isStaffMapping(mapping)) {
    return { eligible: false, reason: RENEW_RESTORE_BLOCK.STAFF_FORBIDDEN, needsRestore: false };
  }
  if (mapping.enrollmentStatus === "NOT_ENROLLED") {
    return { eligible: false, reason: RENEW_RESTORE_BLOCK.NOT_ENROLLED, needsRestore: false };
  }

  const holdIds = getProductionApplyHoldMappingIds(env);
  if (applyHold === true || holdIds.includes(String(mapping.id))) {
    return { eligible: false, reason: RENEW_RESTORE_BLOCK.APPLY_HOLD, needsRestore: true };
  }

  if (hasOpenLifecycleJob === true) {
    return {
      eligible: false,
      reason: RENEW_RESTORE_BLOCK.OPEN_LIFECYCLE_JOB,
      needsRestore: true,
    };
  }

  const dev = device || mapping.device;
  const admsReenrollOk =
    String(dev?.connectionMode || "").toUpperCase() === "ADMS" &&
    String(env.ZK_ADMS_RENEW_REENROLL_WITHOUT_BACKUP || "true").toLowerCase() !==
      "false";

  if (cryptoKeyAvailable === false && !admsReenrollOk) {
    return {
      eligible: false,
      reason: RENEW_RESTORE_BLOCK.CRYPTO_KEY_UNAVAILABLE,
      needsRestore: true,
    };
  }

  if (dev && String(dev.status || "") !== "ACTIVE") {
    return {
      eligible: false,
      reason: RENEW_RESTORE_BLOCK.DEVICE_INACTIVE,
      needsRestore: true,
    };
  }
  if (
    dev &&
    (String(dev.connectionStatus || "").toUpperCase() === "OFFLINE" ||
      String(dev.connectionStatus || "").toUpperCase() === "DISCONNECTED")
  ) {
    // Still enqueue as PENDING — worker leaves PENDING_DEVICE_OFFLINE.
    // Eligibility for *starting hardware* is separate; enqueue is allowed.
  }

  if (!backup) {
    if (admsReenrollOk) {
      return { eligible: true, reason: null, needsRestore: true, admsReenroll: true };
    }
    return { eligible: false, reason: RENEW_RESTORE_BLOCK.NO_BACKUP, needsRestore: true };
  }
  if (!isRestorableBackup(backup) && !isVerifiedBackup(backup)) {
    if (admsReenrollOk) {
      return { eligible: true, reason: null, needsRestore: true, admsReenroll: true };
    }
    return { eligible: false, reason: RENEW_RESTORE_BLOCK.BACKUP_INVALID, needsRestore: true };
  }
  if (!backupIdentityMatches({ backup, device: dev, mapping }) && !admsReenrollOk) {
    return {
      eligible: false,
      reason: RENEW_RESTORE_BLOCK.BACKUP_IDENTITY_MISMATCH,
      needsRestore: true,
    };
  }

  // Already restored and authorized — never re-queue (avoids hold thrash).
  if (
    isOnDevice(mapping) &&
    String(backup?.status || "") === "RESTORED" &&
    mapping.authorizationStatus === "ENABLED" &&
    mapping.restoreRequiredUntilVerified !== true
  ) {
    return {
      eligible: false,
      reason: RENEW_RESTORE_BLOCK.ALREADY_VERIFIED_ON_DEVICE,
      needsRestore: false,
    };
  }

  // ON_DEVICE with restorable backup may still be queued after renewal so the
  // worker can re-verify SHA (existing lifecycle contract); Phase 8J still
  // blocks silent DISABLED→ENABLED from membership sync/reactivation alone.
  if (
    isUnknownState(mapping) &&
    !isRestorableBackup(backup) &&
    !isVerifiedBackup(backup)
  ) {
    return {
      eligible: false,
      reason: RENEW_RESTORE_BLOCK.MAPPING_UNKNOWN_STATE,
      needsRestore: true,
    };
  }

  return { eligible: true, reason: null, needsRestore: true };
}

/**
 * Whether an open lifecycle job blocks a new RENEW_RESTORE enqueue.
 */
export function isOpenLifecycleJobBlocking(job) {
  if (!job) return false;
  return OPEN_RENEW_RESTORE_STATUSES.includes(String(job.status || ""));
}
