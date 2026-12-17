/**
 * Phase 8M — pure EXPIRE_DELETE eligibility (fail-closed).
 * Used by enqueueExpireDeleteJobs; does not touch DB/hardware.
 */
import { getProductionApplyHoldMappingIds } from "./lifecycle.hardware-allowlist.js";
import {
  isMemberCodeInLifecycleScope,
  isLifecycleEnqueueEnabled,
  isLifecyclePilotOnlyMode,
} from "./lifecycle.pilot.js";
import {
  backupIdentityMatches,
  fingerIndexesFromBackup,
  isStaffMapping,
  isVerifiedBackup,
} from "./lifecycle.orchestration.js";
import { OPEN_RENEW_RESTORE_STATUSES } from "./lifecycle.auth-hold.js";

export const EXPIRE_DELETE_BLOCK = Object.freeze({
  LIFECYCLE_DISABLED: "LIFECYCLE_DISABLED",
  PILOT_SCOPE_EXCLUDED: "PILOT_SCOPE_EXCLUDED",
  MEMBERSHIP_NOT_EXPIRED: "MEMBERSHIP_NOT_EXPIRED",
  MEMBERSHIP_RENEWED_ACTIVE: "MEMBERSHIP_RENEWED_ACTIVE",
  MEMBERSHIP_INFO_UNAVAILABLE: "MEMBERSHIP_INFO_UNAVAILABLE",
  STAFF_FORBIDDEN: "STAFF_FORBIDDEN",
  NOT_ENROLLED: "NOT_ENROLLED",
  NO_BACKUP: "NO_BACKUP",
  BACKUP_INVALID: "BACKUP_INVALID",
  BACKUP_DECRYPT_FAILED: "BACKUP_DECRYPT_FAILED",
  CRYPTO_KEY_UNAVAILABLE: "CRYPTO_KEY_UNAVAILABLE",
  BACKUP_IDENTITY_MISMATCH: "BACKUP_IDENTITY_MISMATCH",
  PIN_MISMATCH: "PIN_MISMATCH",
  FINGER_INDEX_MISMATCH: "FINGER_INDEX_MISMATCH",
  APPLY_HOLD: "APPLY_HOLD",
  OPEN_LIFECYCLE_JOB: "OPEN_LIFECYCLE_JOB",
  DEVICE_INACTIVE: "DEVICE_INACTIVE",
});

export function isOpenExpireJobBlocking(job) {
  if (!job) return false;
  return OPEN_RENEW_RESTORE_STATUSES.includes(String(job.status || ""));
}

/**
 * Latest membership for the member must be EXPIRED to enqueue delete.
 * If any ACTIVE membership exists now, treat as renewed / not eligible.
 */
export function evaluateExpireDeleteMembershipGates({
  memberships = [],
  lifecycleEnabled = false,
  memberCode = null,
  env = process.env,
} = {}) {
  if (!lifecycleEnabled && !isLifecycleEnqueueEnabled(env)) {
    return { allowed: false, reason: EXPIRE_DELETE_BLOCK.LIFECYCLE_DISABLED };
  }
  if (!isMemberCodeInLifecycleScope(memberCode, env)) {
    return { allowed: false, reason: EXPIRE_DELETE_BLOCK.PILOT_SCOPE_EXCLUDED };
  }

  const list = Array.isArray(memberships) ? memberships : [];
  // Fail-closed: missing membership rows are not positive evidence of
  // "no ACTIVE membership" — refuse EXPIRE_DELETE until rows are available.
  if (list.length === 0) {
    return {
      allowed: false,
      reason: EXPIRE_DELETE_BLOCK.MEMBERSHIP_INFO_UNAVAILABLE,
    };
  }
  const hasActive = list.some((m) => String(m?.status || "") === "ACTIVE");
  if (hasActive) {
    return { allowed: false, reason: EXPIRE_DELETE_BLOCK.MEMBERSHIP_RENEWED_ACTIVE };
  }
  const hasExpired = list.some((m) => String(m?.status || "") === "EXPIRED");
  if (!hasExpired) {
    return { allowed: false, reason: EXPIRE_DELETE_BLOCK.MEMBERSHIP_NOT_EXPIRED };
  }
  return { allowed: true, reason: null };
}

/**
 * Per-mapping expire-delete eligibility after membership gates.
 *
 * @param {{ expectedPin?: string|null, expectedFingerIndexes?: number[]|null, backupDecryptOk?: boolean|null, cryptoKeyAvailable?: boolean|null }} opts
 */
export function evaluateExpireDeleteMappingEligibility({
  mapping = null,
  backup = null,
  device = null,
  applyHold = false,
  hasOpenLifecycleJob = false,
  expectedPin = null,
  expectedFingerIndexes = null,
  backupDecryptOk = null,
  cryptoKeyAvailable = null,
  env = process.env,
} = {}) {
  if (!mapping) {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.NOT_ENROLLED };
  }
  if (isStaffMapping(mapping)) {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.STAFF_FORBIDDEN };
  }
  if (mapping.enrollmentStatus === "NOT_ENROLLED") {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.NOT_ENROLLED };
  }

  if (isLifecyclePilotOnlyMode(env)) {
    const code = mapping.memberCode || mapping.member?.memberCode;
    if (!isMemberCodeInLifecycleScope(code, env)) {
      return { eligible: false, reason: EXPIRE_DELETE_BLOCK.PILOT_SCOPE_EXCLUDED };
    }
  }

  const holdIds = getProductionApplyHoldMappingIds(env);
  if (applyHold === true || holdIds.includes(String(mapping.id))) {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.APPLY_HOLD };
  }

  if (hasOpenLifecycleJob === true) {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.OPEN_LIFECYCLE_JOB };
  }

  const dev = device || mapping.device;
  if (dev && String(dev.status || "") !== "ACTIVE") {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.DEVICE_INACTIVE };
  }

  // ADMS enroll often has no COM template backup — still allow hardware delete
  // so expired members do not keep working fingerprints on the device.
  const admsNoBackupOk =
    String(dev?.connectionMode || "").toUpperCase() === "ADMS" &&
    String(env.ZK_ADMS_EXPIRE_DELETE_WITHOUT_BACKUP || "true").toLowerCase() !==
      "false" &&
    String(env.ZK_ADMS_EXPIRE_DELETE_WITHOUT_BACKUP || "true").toLowerCase() !==
      "0";

  if (cryptoKeyAvailable === false && !admsNoBackupOk) {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.CRYPTO_KEY_UNAVAILABLE };
  }

  if (!backup) {
    if (admsNoBackupOk) {
      return { eligible: true, reason: null, admsDeleteWithoutBackup: true };
    }
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.NO_BACKUP };
  }
  if (!isVerifiedBackup(backup)) {
    if (admsNoBackupOk) {
      return { eligible: true, reason: null, admsDeleteWithoutBackup: true };
    }
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.BACKUP_INVALID };
  }
  if (backupDecryptOk === false && !admsNoBackupOk) {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.BACKUP_DECRYPT_FAILED };
  }
  if (!backupIdentityMatches({ backup, device: dev, mapping }) && !admsNoBackupOk) {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.BACKUP_IDENTITY_MISMATCH };
  }

  if (
    expectedPin != null &&
    String(expectedPin).trim() !== "" &&
    String(mapping.deviceUserId) !== String(expectedPin)
  ) {
    return { eligible: false, reason: EXPIRE_DELETE_BLOCK.PIN_MISMATCH };
  }

  if (Array.isArray(expectedFingerIndexes) && expectedFingerIndexes.length) {
    const backupFingers = new Set(fingerIndexesFromBackup(backup).map(Number));
    const expected = expectedFingerIndexes.map(Number);
    const mismatch = expected.some((f) => !backupFingers.has(f));
    if (mismatch) {
      return { eligible: false, reason: EXPIRE_DELETE_BLOCK.FINGER_INDEX_MISMATCH };
    }
  }

  return { eligible: true, reason: null };
}
