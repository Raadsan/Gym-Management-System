/**
 * Pure biometric lifecycle decisions — no Prisma, no COM.
 * Device adapters are injected by the job runner.
 */

export const VERIFIED_BACKUP_STATUSES = new Set(["VERIFIED", "DELETED_ON_DEVICE", "RESTORED"]);

export function isStaffMapping(row) {
  return Boolean(row?.userId) || row?.personType === "STAFF" || row?.kind === "staff";
}

export function hasEnvelopeChecksum(backup) {
  return typeof backup?.envelopeChecksum === "string" && Boolean(backup.envelopeChecksum.trim());
}

export function isVerifiedBackup(backup) {
  if (!backup || backup.status === "INVALID") return false;
  // Incomplete backups (no envelope checksum) are never authorization for delete/restore.
  if (!hasEnvelopeChecksum(backup)) return false;
  // STORED alone is never enough — delete/restore require verification.
  if (backup.status === "STORED" && !backup.verifiedAt) return false;
  return (
    backup.status === "VERIFIED" ||
    backup.status === "DELETED_ON_DEVICE" ||
    backup.status === "RESTORED" ||
    Boolean(backup.verifiedAt)
  );
}

/** Backups that may still be restored onto the device. */
export function isRestorableBackup(backup) {
  if (!backup || backup.status === "INVALID") return false;
  if (!hasEnvelopeChecksum(backup)) return false;
  return (
    backup.status === "VERIFIED" ||
    backup.status === "DELETED_ON_DEVICE" ||
    (backup.status === "RESTORED" && Boolean(backup.verifiedAt)) ||
    (Boolean(backup.verifiedAt) && backup.status !== "STORED")
  );
}

export function backupIdentityMatches({ backup, device, mapping }) {
  if (!backup || !device || !mapping) return false;
  if (String(backup.deviceId) !== String(device.id)) return false;
  if (String(backup.deviceUserId) !== String(mapping.deviceUserId)) return false;
  if (
    backup.deviceSerialNumber &&
    device.serialNumber &&
    String(backup.deviceSerialNumber) !== String(device.serialNumber)
  ) {
    return false;
  }
  if (
    backup.memberBiometricId &&
    mapping.id &&
    String(backup.memberBiometricId) !== String(mapping.id)
  ) {
    return false;
  }
  return true;
}

export function fingerIndexesFromBackup(backup) {
  if (Array.isArray(backup?.fingerIndexes)) return backup.fingerIndexes.map(Number);
  if (Array.isArray(backup?.encryptedFingers)) {
    return backup.encryptedFingers.map((f) => Number(f.fingerIndex));
  }
  return [];
}

/**
 * Decide expire-delete path.
 * NEVER deletes without a verified backup.
 */
export function planExpireDelete({ mapping, backup, device, isStaff = false }) {
  if (isStaff || isStaffMapping(mapping)) {
    return {
      action: "SKIP",
      reason: "STAFF_MAPPING",
      mayDelete: false,
      disableAuth: false,
      nextJobStatus: "SKIPPED_NOT_ELIGIBLE",
    };
  }
  if (!mapping || mapping.enrollmentStatus === "NOT_ENROLLED") {
    return {
      action: "SKIP",
      reason: "NO_ENROLLED_TEMPLATE",
      mayDelete: false,
      disableAuth: true,
      nextJobStatus: "SKIPPED_NOT_ELIGIBLE",
    };
  }
  const admsNoBackupOk =
    String(device?.connectionMode || "").toUpperCase() === "ADMS" &&
    String(process.env.ZK_ADMS_EXPIRE_DELETE_WITHOUT_BACKUP || "true").toLowerCase() !==
      "false";

  // ADMS: wipe every finger slot for the PIN (keep USERINFO). FID=0 alone
  // left residual templates on some K40 units after a successful ACK.
  const admsAllFingerSlots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const isAdms = String(device?.connectionMode || "").toUpperCase() === "ADMS";

  if (!isVerifiedBackup(backup)) {
    if (admsNoBackupOk) {
      // Fingerprint templates only — keep USERINFO on device so renew can
      // restore/re-enroll the same PIN without recreating the whole user.
      return {
        action: "DELETE",
        reason: "ADMS_DELETE_FP_WITHOUT_BACKUP",
        mayDelete: true,
        disableAuth: true,
        fingerIndexes: admsAllFingerSlots,
        deleteEntireUser: false,
        allowUnbackedDelete: true,
        preserveMapping: true,
        preserveBackupRef: true,
        nextJobStatus: "SUCCEEDED",
      };
    }
    return {
      action: "SKIP_NO_BACKUP",
      reason: "NO_VERIFIED_BACKUP",
      mayDelete: false,
      disableAuth: true,
      nextJobStatus: "SKIPPED_NO_BACKUP",
    };
  }
  if (!backupIdentityMatches({ backup, device, mapping })) {
    return {
      action: "FAIL",
      reason: "BACKUP_IDENTITY_MISMATCH",
      mayDelete: false,
      disableAuth: true,
      nextJobStatus: "FAILED",
    };
  }

  const fromBackup = fingerIndexesFromBackup(backup);
  return {
    action: "DELETE",
    reason: null,
    mayDelete: true,
    disableAuth: true,
    fingerIndexes: isAdms
      ? [...new Set([...fromBackup.map(Number), ...admsAllFingerSlots])]
      : fromBackup,
    preserveMapping: true,
    preserveBackupRef: true,
    nextJobStatus: "SUCCEEDED",
  };
}

/**
 * Decide renew-restore path.
 * NEVER enables auth before successful restore verification.
 * Requires fully paid valid membership before restore is allowed.
 */
export function planRenewRestore({
  mapping,
  backup,
  device,
  membershipFullyPaid = false,
  membershipValid = false,
  isStaff = false,
  deviceOnline = true,
  restoreVerified = false,
  alreadyOnDeviceVerified = false,
  checksumValid = true,
}) {
  if (isStaff || isStaffMapping(mapping)) {
    return {
      action: "SKIP",
      reason: "STAFF_MAPPING",
      mayRestore: false,
      enableAuth: false,
      nextJobStatus: "SKIPPED_NOT_ELIGIBLE",
    };
  }
  if (!membershipValid || !membershipFullyPaid) {
    return {
      action: "SKIP",
      reason: !membershipFullyPaid ? "PAYMENT_INCOMPLETE" : "MEMBERSHIP_INVALID",
      mayRestore: false,
      enableAuth: false,
      nextJobStatus: "SKIPPED_NOT_ELIGIBLE",
    };
  }
  const admsReenrollOk =
    String(device?.connectionMode || "").toUpperCase() === "ADMS" &&
    String(process.env.ZK_ADMS_RENEW_REENROLL_WITHOUT_BACKUP || "true").toLowerCase() !==
      "false";

  if (!isRestorableBackup(backup) && !isVerifiedBackup(backup)) {
    // No COM template backup (typical after ADMS enroll): renew = remote ENROLL_FP again.
    if (admsReenrollOk) {
      return {
        action: "RE_ENROLL",
        reason: "ADMS_REENROLL_WITHOUT_BACKUP",
        mayRestore: false,
        mayReenroll: true,
        enableAuth: false,
        fingerIndexes: [0],
        nextJobStatus: "SUCCEEDED",
      };
    }
    return {
      action: "SKIP",
      reason: "NO_VERIFIED_BACKUP",
      mayRestore: false,
      enableAuth: false,
      nextJobStatus: "SKIPPED_NO_BACKUP",
    };
  }
  if (!checksumValid) {
    return {
      action: "FAIL",
      reason: "INVALID_BACKUP_CHECKSUM",
      mayRestore: false,
      enableAuth: false,
      nextJobStatus: "FAILED",
    };
  }
  if (!backupIdentityMatches({ backup, device, mapping })) {
    return {
      action: "FAIL",
      reason: "BACKUP_IDENTITY_MISMATCH",
      mayRestore: false,
      enableAuth: false,
      nextJobStatus: "FAILED",
    };
  }
  if (!deviceOnline) {
    return {
      action: "WAIT_DEVICE",
      reason: "DEVICE_OFFLINE",
      mayRestore: false,
      enableAuth: false,
      nextJobStatus: "PENDING_DEVICE_OFFLINE",
    };
  }
  if (alreadyOnDeviceVerified || restoreVerified) {
    return {
      action: "ENABLE",
      reason: alreadyOnDeviceVerified ? "ALREADY_ON_DEVICE" : "RESTORE_VERIFIED",
      mayRestore: false,
      enableAuth: true,
      setMappingActive: true,
      nextJobStatus: "SUCCEEDED",
    };
  }

  return {
    action: "RESTORE",
    reason: null,
    mayRestore: true,
    enableAuth: false, // only after verification callback
    fingerIndexes: fingerIndexesFromBackup(backup),
    preservePin: String(mapping.deviceUserId),
    nextJobStatus: "RUNNING",
  };
}

/**
 * Apply restore outcome to authorization decision.
 *
 * Physical deviceTemplateState rules:
 * - Success (restore + exact SHA readback): ON_DEVICE
 * - Failure: never claim REMOVED unless deviceAbsenceConfirmed
 * - Otherwise preserve previousDeviceTemplateState (last known physical state)
 */
export function finalizeRestoreAuthorization({
  restoreOk,
  verifyOk,
  previousDeviceTemplateState = null,
  deviceAbsenceConfirmed = false,
} = {}) {
  if (restoreOk && verifyOk) {
    return {
      enableAuth: true,
      setMappingActive: true,
      deviceTemplateState: "ON_DEVICE",
      preservePhysicalState: false,
      backupStatus: "RESTORED",
      restoreRequiredUntilVerified: false,
      authorizationStatus: "ENABLED",
      nextJobStatus: "SUCCEEDED",
    };
  }

  const preservePhysicalState = deviceAbsenceConfirmed !== true;
  return {
    enableAuth: false,
    setMappingActive: false,
    // Only report REMOVED when absence was independently confirmed.
    deviceTemplateState: preservePhysicalState
      ? previousDeviceTemplateState
      : "REMOVED",
    preservePhysicalState,
    authorizationStatus: "DISABLED",
    restoreRequiredUntilVerified: true,
    nextJobStatus: "FAILED",
  };
}

/** @param {"dry"|"apply"} mode */
export function normalizeLifecycleJobMode(mode) {
  return mode === "apply" ? "apply" : "dry";
}

/**
 * Resolve queued job mode from idempotency key / resultJson.
 * Hardware is never allowed for :dry jobs, even if env APPLY is later true.
 */
export function lifecycleModeFromJob(job) {
  if (job?.resultJson?.mode === "apply" || job?.resultJson?.mode === "dry") {
    return normalizeLifecycleJobMode(job.resultJson.mode);
  }
  const key = String(job?.idempotencyKey || "");
  if (key.endsWith(":apply")) return "apply";
  return "dry";
}

/**
 * Effective hardware permission for a job: requires queued mode=apply AND env APPLY.
 */
export function jobAllowsHardware(job, envApplyEnabled) {
  return lifecycleModeFromJob(job) === "apply" && Boolean(envApplyEnabled);
}

/**
 * Dry-run and APPLY use distinct keys so dry-run SUCCEEDED never blocks a
 * later approved APPLY job. Duplicate dry or duplicate apply remain idempotent.
 */
export function expireIdempotencyKey(memberBiometricId, calendarDay, mode = "dry") {
  const m = normalizeLifecycleJobMode(mode);
  return `expire:${memberBiometricId}:${calendarDay}:${m}`;
}

export function renewIdempotencyKey(memberBiometricId, renewedMembershipId, mode = "dry") {
  const m = normalizeLifecycleJobMode(mode);
  return `renew:${memberBiometricId}:${renewedMembershipId}:${m}`;
}

export function backoffMs(attempt) {
  const n = Math.max(1, Number(attempt) || 1);
  return Math.min(60 * 60 * 1000, 5_000 * 2 ** Math.min(n, 8));
}

/**
 * Independently verify device read-back hashes against backup plaintextSha256.
 * Does not trust a port-level verifyOk boolean alone.
 *
 * @param {{
 *   expectedFingers: Array<{ fingerIndex: number, plaintextSha256: string }>,
 *   readback: Array<{ fingerIndex: number, plaintextSha256?: string|null, present?: boolean }>|null,
 * }} input
 */
export function verifyReadbackAgainstBackup({ expectedFingers = [], readback = null } = {}) {
  if (!expectedFingers.length) {
    return {
      ok: false,
      reason: "NO_EXPECTED_FINGERS",
      missingIndexes: [],
      mismatchedIndexes: [],
      matchedIndexes: [],
    };
  }
  if (!Array.isArray(readback)) {
    return {
      ok: false,
      reason: "NO_READBACK",
      missingIndexes: expectedFingers.map((f) => Number(f.fingerIndex)),
      mismatchedIndexes: [],
      matchedIndexes: [],
    };
  }

  const byIndex = new Map(
    readback.map((r) => [Number(r.fingerIndex), r])
  );
  const missingIndexes = [];
  const mismatchedIndexes = [];
  const matchedIndexes = [];

  for (const expected of expectedFingers) {
    const idx = Number(expected.fingerIndex);
    const got = byIndex.get(idx);
    if (!got || got.present === false || !got.plaintextSha256) {
      missingIndexes.push(idx);
      continue;
    }
    if (String(got.plaintextSha256) !== String(expected.plaintextSha256)) {
      mismatchedIndexes.push(idx);
      continue;
    }
    matchedIndexes.push(idx);
  }

  const ok =
    missingIndexes.length === 0 &&
    mismatchedIndexes.length === 0 &&
    matchedIndexes.length === expectedFingers.length;

  return {
    ok,
    reason: ok
      ? null
      : missingIndexes.length
        ? "MISSING_FINGER_INDEX"
        : "READBACK_CHECKSUM_MISMATCH",
    missingIndexes,
    mismatchedIndexes,
    matchedIndexes,
  };
}

/**
 * Decide whether probe state already matches a completed expire-delete.
 *
 * Fail-closed: when `probeOk` is explicitly false, never treat empty
 * presentIndexes as proof of absence (failed export / timeout / malformed).
 * When `probeOk` is omitted, index-only callers keep prior behavior.
 */
export function reconcileExpireProbe({
  expectedIndexes = [],
  presentIndexes = [],
  probeOk,
} = {}) {
  if (probeOk === false) {
    return {
      action: "UNCERTAIN",
      mayDelete: false,
      reason: "PROBE_FAILED",
      stillPresent: [],
    };
  }
  if (probeOk === true && !Array.isArray(presentIndexes)) {
    return {
      action: "UNCERTAIN",
      mayDelete: false,
      reason: "PROBE_MALFORMED",
      stillPresent: [],
    };
  }
  const expected = expectedIndexes.map(Number);
  const present = new Set((presentIndexes || []).map(Number));
  const stillPresent = expected.filter((i) => present.has(i));
  if (stillPresent.length === 0) {
    return {
      action: "ALREADY_DELETED",
      mayDelete: false,
      reason: "PROBE_FINGERS_ABSENT",
    };
  }
  return {
    action: "DELETE",
    mayDelete: true,
    reason: null,
    stillPresent,
  };
}

/**
 * Decide whether probe already shows verified restore on device.
 */
export function reconcileRestoreProbe({
  expectedFingers = [],
  readback = null,
} = {}) {
  const check = verifyReadbackAgainstBackup({ expectedFingers, readback });
  if (check.ok) {
    return {
      action: "ALREADY_RESTORED",
      mayRestore: false,
      enableAuth: true,
      reason: "PROBE_CHECKSUMS_MATCH",
      verification: check,
    };
  }
  if (check.reason === "MISSING_FINGER_INDEX" || check.reason === "NO_READBACK") {
    return {
      action: "RESTORE",
      mayRestore: true,
      enableAuth: false,
      reason: check.reason,
      verification: check,
    };
  }
  // Mismatch / uncertain → do not enable; do not blindly overwrite without care
  return {
    action: "FAIL",
    mayRestore: false,
    enableAuth: false,
    reason: check.reason,
    verification: check,
  };
}
