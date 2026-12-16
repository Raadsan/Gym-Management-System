/**
 * Membership / boot catch-up authorization decisions (Phase 8J).
 *
 * Membership synchronization may DISABLE authorization when membership or
 * fail-closed gates require it, but must NEVER upgrade DISABLED → ENABLED.
 *
 * Enabling authorization is reserved for explicitly approved lifecycle /
 * enrollment / restore workflows that call a separate enable path.
 */

import { getProductionApplyHoldMappingIds } from "../lifecycle/lifecycle.hardware-allowlist.js";
import {
  isDeviceTemplateRemoved,
  isRestoreRequired,
} from "../lifecycle/lifecycle.auth-hold.js";

export const MEMBERSHIP_SYNC_AUTH_REASON = Object.freeze({
  APPLY_HOLD: "APPLY_HOLD",
  RESTORE_HOLD: "LIFECYCLE_RESTORE_REQUIRED",
  TEMPLATE_REMOVED: "DEVICE_TEMPLATE_REMOVED",
  TEMPLATE_UNVERIFIED: "BIOMETRIC_TEMPLATE_UNVERIFIED",
  LIFECYCLE_JOB_OPEN: "LIFECYCLE_JOB_BLOCKING",
  MEMBERSHIP_UNAUTHORIZED: "MEMBERSHIP_UNAUTHORIZED",
  SYNC_DOES_NOT_ENABLE: "MEMBERSHIP_SYNC_DOES_NOT_ENABLE",
  PRESERVED_ENABLED: null,
});

function isOnDevice(mapping) {
  const state = String(mapping?.deviceTemplateState || "");
  return state === "ON_DEVICE" || state === "PRESENT";
}

/**
 * Hard fail-closed blocks that forbid ENABLED under any membership sync.
 */
export function evaluateMembershipSyncHardBlock({
  mapping = null,
  applyHold = false,
  hasOpenLifecycleJobs = false,
} = {}) {
  if (applyHold === true) {
    return { blocked: true, reason: MEMBERSHIP_SYNC_AUTH_REASON.APPLY_HOLD };
  }
  if (isRestoreRequired(mapping)) {
    return { blocked: true, reason: MEMBERSHIP_SYNC_AUTH_REASON.RESTORE_HOLD };
  }
  if (isDeviceTemplateRemoved(mapping)) {
    return {
      blocked: true,
      reason: MEMBERSHIP_SYNC_AUTH_REASON.TEMPLATE_REMOVED,
    };
  }
  if (!isOnDevice(mapping)) {
    return {
      blocked: true,
      reason: MEMBERSHIP_SYNC_AUTH_REASON.TEMPLATE_UNVERIFIED,
    };
  }
  if (hasOpenLifecycleJobs === true) {
    return {
      blocked: true,
      reason: MEMBERSHIP_SYNC_AUTH_REASON.LIFECYCLE_JOB_OPEN,
    };
  }
  return { blocked: false, reason: null };
}

/**
 * Pure decision for membership_active_sync / boot catch-up / expiry sync.
 *
 * Rules:
 * 1. Hard blocks → DISABLED (never ENABLED).
 * 2. Membership unauthorized → DISABLED.
 * 3. Membership authorized + currently ENABLED + no hard block → preserve ENABLED.
 * 4. Membership authorized + currently DISABLED → stay DISABLED (no silent upgrade).
 *
 * @returns {{
 *   authorizationStatus: "ENABLED"|"DISABLED",
 *   authorized: boolean,
 *   reason: string|null,
 *   upgraded: boolean,
 *   preservedEnabled: boolean,
 *   hardBlocked: boolean,
 * }}
 */
export function resolveMembershipSyncAuthorizationDecision({
  currentAuthorizationStatus = "DISABLED",
  membershipAuthorized = false,
  mapping = null,
  applyHold = false,
  hasOpenLifecycleJobs = false,
} = {}) {
  const hard = evaluateMembershipSyncHardBlock({
    mapping,
    applyHold,
    hasOpenLifecycleJobs,
  });
  if (hard.blocked) {
    return {
      authorizationStatus: "DISABLED",
      authorized: false,
      reason: hard.reason,
      upgraded: false,
      preservedEnabled: false,
      hardBlocked: true,
    };
  }

  if (membershipAuthorized !== true) {
    return {
      authorizationStatus: "DISABLED",
      authorized: false,
      reason: MEMBERSHIP_SYNC_AUTH_REASON.MEMBERSHIP_UNAUTHORIZED,
      upgraded: false,
      preservedEnabled: false,
      hardBlocked: false,
    };
  }

  if (currentAuthorizationStatus === "ENABLED") {
    return {
      authorizationStatus: "ENABLED",
      authorized: true,
      reason: MEMBERSHIP_SYNC_AUTH_REASON.PRESERVED_ENABLED,
      upgraded: false,
      preservedEnabled: true,
      hardBlocked: false,
    };
  }

  return {
    authorizationStatus: "DISABLED",
    authorized: false,
    reason: MEMBERSHIP_SYNC_AUTH_REASON.SYNC_DOES_NOT_ENABLE,
    upgraded: false,
    preservedEnabled: false,
    hardBlocked: false,
  };
}

/**
 * Resolve APPLY_HOLD for a mapping id from env (fail-closed).
 */
export function isMappingOnApplyHold(mappingId, env = process.env) {
  const id = String(mappingId || "").trim();
  if (!id) return false;
  return getProductionApplyHoldMappingIds(env).includes(id);
}

/**
 * Open lifecycle job statuses that block ENABLE during membership sync.
 */
export const OPEN_LIFECYCLE_JOB_STATUSES_FOR_SYNC = Object.freeze([
  "PENDING",
  "RUNNING",
  "PENDING_DEVICE_OFFLINE",
]);

/**
 * Load mapping ids that have open lifecycle jobs (any type).
 * @returns {Promise<Set<string>>}
 */
export async function loadOpenLifecycleJobHolds(db, memberBiometricIds = []) {
  const ids = [...new Set((memberBiometricIds || []).filter(Boolean))];
  const holds = new Set();
  if (!ids.length || !db?.biometricLifecycleJob?.findMany) return holds;

  const rows = await db.biometricLifecycleJob.findMany({
    where: {
      memberBiometricId: { in: ids },
      status: { in: [...OPEN_LIFECYCLE_JOB_STATUSES_FOR_SYNC] },
    },
    select: { memberBiometricId: true },
  });
  for (const row of rows) {
    if (row.memberBiometricId) holds.add(row.memberBiometricId);
  }
  return holds;
}
