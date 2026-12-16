/**
 * Durable restore-required authorization hold.
 *
 * Hold flag: MemberBiometric.restoreRequiredUntilVerified
 * Physical state: MemberBiometric.deviceTemplateState (confirmed device evidence only)
 *
 * These must never be conflated. FAILED / dry-run / restart must not clear the hold.
 *
 * Fail-closed enable gate (independent of open RENEW_RESTORE jobs):
 * NEVER enable when REMOVED, restoreRequiredUntilVerified, missing/invalid
 * restorable backup while restore is required, or restore not yet verified.
 */

/** Jobs that still mean restore is unfinished (open only). */
export const OPEN_RENEW_RESTORE_STATUSES = Object.freeze([
  "PENDING",
  "RUNNING",
  "PENDING_DEVICE_OFFLINE",
]);

/** Blocking job statuses (FAILED does not clear the hold). */
export const BLOCKING_RENEW_RESTORE_STATUSES = Object.freeze([
  ...OPEN_RENEW_RESTORE_STATUSES,
  "FAILED",
]);

const RESTORABLE_BACKUP_STATUSES = new Set([
  "VERIFIED",
  "DELETED_ON_DEVICE",
  "RESTORED",
]);

/**
 * Durable mapping-level hold (independent of deviceTemplateState).
 */
export function isRestoreRequired(mapping) {
  return mapping?.restoreRequiredUntilVerified === true;
}

/**
 * True when physical template is confirmed absent on device.
 */
export function isDeviceTemplateRemoved(mapping) {
  return String(mapping?.deviceTemplateState || "") === "REMOVED";
}

/**
 * Backup is usable for restore verification paths.
 * Null backup is invalid when a restore/REMOVED gate applies.
 */
export function isBackupValidForRestoreEnable(backup) {
  if (!backup || !backup.id) return false;
  const status = String(backup.status || "");
  if (!RESTORABLE_BACKUP_STATUSES.has(status)) return false;
  if (backup.envelopeChecksum == null || String(backup.envelopeChecksum).trim() === "") {
    return false;
  }
  return true;
}

function isDeviceTemplateOnDevice(mapping) {
  const state = String(mapping?.deviceTemplateState || "");
  return state === "ON_DEVICE" || state === "PRESENT";
}

/**
 * Reasons that forbid enabling biometric authorization — even for ACTIVE+PAID.
 * Open RENEW_RESTORE is one signal, not the only one.
 * APPLY_HOLD and unverified device state are hard blocks.
 *
 * @returns {{ allowed: boolean, reason: string|null }}
 */
export function evaluateBiometricEnableGate({
  mapping = null,
  backup = null,
  hasOpenRenewRestore = false,
  hasOpenLifecycleJobs = false,
  applyHold = false,
  restoreVerified = false,
} = {}) {
  if (applyHold === true) {
    return { allowed: false, reason: "APPLY_HOLD" };
  }
  if (isRestoreRequired(mapping)) {
    // Hold clears only after verified restore (caller must clear the DB flag).
    void restoreVerified;
    return { allowed: false, reason: "LIFECYCLE_RESTORE_REQUIRED" };
  }
  if (isDeviceTemplateRemoved(mapping)) {
    return { allowed: false, reason: "DEVICE_TEMPLATE_REMOVED" };
  }
  if (hasOpenRenewRestore || hasOpenLifecycleJobs) {
    return {
      allowed: false,
      reason: hasOpenRenewRestore
        ? "LIFECYCLE_RENEW_RESTORE_PENDING"
        : "LIFECYCLE_JOB_BLOCKING",
    };
  }
  // When a mapping row is supplied, unverified/UNKNOWN/null never enables.
  if (mapping != null && !isDeviceTemplateOnDevice(mapping)) {
    return { allowed: false, reason: "BIOMETRIC_TEMPLATE_UNVERIFIED" };
  }
  // Explicit invalid backup object while restore/REMOVED semantics apply.
  if (
    backup != null &&
    mapping?.activeBackupId &&
    !isBackupValidForRestoreEnable(backup)
  ) {
    return { allowed: false, reason: "BACKUP_INVALID_OR_MISSING" };
  }
  if (backup === null && mapping?.activeBackupId && isDeviceTemplateRemoved(mapping)) {
    return { allowed: false, reason: "BACKUP_INVALID_OR_MISSING" };
  }
  return { allowed: true, reason: null };
}

/**
 * Pure decision: force DISABLED when any fail-closed gate applies.
 * Membership ACTIVE+PAID alone must never bypass this.
 */
export function applyLifecycleRenewAuthHold({
  desiredAuthorized = false,
  hasOpenRenewRestore = false,
  hasOpenLifecycleJobs = false,
  applyHold = false,
  restoreRequired = false,
  mapping = null,
  backup = null,
  restoreVerified = false,
} = {}) {
  const fromFlags = restoreRequired || isRestoreRequired(mapping);
  // Pass null mapping through for legacy boolean-only callers so ON_DEVICE
  // is not inferred from an empty synthetic row.
  const gateMapping =
    mapping != null
      ? mapping
      : fromFlags
        ? { restoreRequiredUntilVerified: true }
        : null;
  const gate = evaluateBiometricEnableGate({
    mapping: gateMapping,
    backup,
    hasOpenRenewRestore,
    hasOpenLifecycleJobs,
    applyHold,
    restoreVerified,
  });

  // Also honor legacy boolean-only callers (no mapping object).
  if (
    !gate.allowed ||
    fromFlags ||
    hasOpenRenewRestore ||
    hasOpenLifecycleJobs ||
    applyHold
  ) {
    const reason =
      gate.reason ||
      (applyHold
        ? "APPLY_HOLD"
        : fromFlags
          ? "LIFECYCLE_RESTORE_REQUIRED"
          : hasOpenRenewRestore
            ? "LIFECYCLE_RENEW_RESTORE_PENDING"
            : hasOpenLifecycleJobs
              ? "LIFECYCLE_JOB_BLOCKING"
              : "BIOMETRIC_ENABLE_BLOCKED");
    return {
      authorized: false,
      authorizationStatus: "DISABLED",
      lifecycleHold: true,
      reason,
    };
  }

  return {
    authorized: Boolean(desiredAuthorized),
    authorizationStatus: desiredAuthorized ? "ENABLED" : "DISABLED",
    lifecycleHold: false,
    reason: null,
  };
}

/**
 * True when the latest RENEW_RESTORE outcome has not verified-enabled auth.
 */
export function isRenewJobBlocking(job) {
  if (!job || job.type !== "RENEW_RESTORE") return false;
  if (BLOCKING_RENEW_RESTORE_STATUSES.includes(job.status)) return true;
  if (job.status === "SUCCEEDED") {
    return job.resultJson?.authEnabled !== true;
  }
  return false;
}

/**
 * Load memberBiometric ids that must stay DISABLED until verified restore.
 * Primary signal: restoreRequiredUntilVerified.
 * Belt-and-suspenders: blocking RENEW_RESTORE jobs.
 *
 * @returns {Promise<Set<string>>}
 */
export async function loadOpenRenewRestoreHolds(db, memberBiometricIds = []) {
  const ids = [...new Set((memberBiometricIds || []).filter(Boolean))];
  const holds = new Set();
  if (!ids.length) return holds;

  if (db?.memberBiometric?.findMany) {
    const mappings = await db.memberBiometric.findMany({
      where: { id: { in: ids } },
    });
    for (const m of mappings) {
      if (isRestoreRequired(m)) holds.add(m.id);
    }
  }

  if (db?.biometricLifecycleJob?.findMany) {
    const rows = await db.biometricLifecycleJob.findMany({
      where: {
        memberBiometricId: { in: ids },
        type: "RENEW_RESTORE",
      },
      orderBy: { createdAt: "desc" },
    });
    const latestByMapping = new Map();
    for (const row of rows) {
      if (!latestByMapping.has(row.memberBiometricId)) {
        latestByMapping.set(row.memberBiometricId, row);
      }
    }
    for (const [mappingId, job] of latestByMapping) {
      if (isRenewJobBlocking(job)) holds.add(mappingId);
    }
  }

  return holds;
}
