import {
  hasEnrolledTemplate,
  resolveMemberOverallBiometricStatus,
} from "../biometric/device-authorization/biometric-status.helper.js";
import { resolveMemberDeviceAuthorization } from "../biometric/device-authorization/device-authorization.evaluate.js";
import {
  isMappingOnApplyHold,
  resolveMembershipSyncAuthorizationDecision,
} from "../biometric/device-authorization/device-authorization.membership-sync-auth.js";

/**
 * Pure plan for biometric handling after membership renewal.
 *
 * Phase 8J / 8K contract:
 * - Reuse existing MemberBiometric mapping / deviceUserId (never create duplicates).
 * - Never enroll, delete, or overwrite fingerprint templates.
 * - Never upgrade DISABLED → ENABLED from renewal reactivation alone.
 * - Enabling authorization requires verified RENEW_RESTORE (SHA readback) or an
 *   already-ENABLED mapping that still passes fail-closed preserve gates.
 * - Partial / invalid renewals keep / force authorization DISABLED.
 * - APPLY_HOLD / restore hold / REMOVED / UNKNOWN never enable.
 */
export function planRenewalBiometricReactivation({
  membershipsAfterRenewal = [],
  existingBiometrics = [],
  device = { id: "d1", status: "ACTIVE", branchId: "b1" },
  at = new Date(),
  env = process.env,
  hasOpenLifecycleJobsByMappingId = null,
} = {}) {
  const mappingCount = (existingBiometrics ?? []).length;
  const hasTemplate = hasEnrolledTemplate(existingBiometrics);
  const primary =
    (existingBiometrics ?? []).find(
      (b) => b && b.enrollmentStatus !== "NOT_ENROLLED"
    ) ?? null;

  const status = resolveMemberOverallBiometricStatus({
    memberships: membershipsAfterRenewal,
    biometrics: existingBiometrics,
    at,
  });

  let deviceAuth = null;
  if (primary) {
    deviceAuth = resolveMemberDeviceAuthorization({
      device,
      registration: {
        ...primary,
        member: {
          id: primary.memberId,
          branchId: device.branchId,
          memberships: membershipsAfterRenewal,
        },
      },
      at,
    });
  }

  const restoreHeld = (existingBiometrics ?? []).some(
    (b) => b && b.restoreRequiredUntilVerified === true
  );
  const templateRemoved = (existingBiometrics ?? []).some(
    (b) =>
      b &&
      b.enrollmentStatus !== "NOT_ENROLLED" &&
      b.deviceTemplateState === "REMOVED"
  );
  const missingRestorableBackup = (existingBiometrics ?? []).some(
    (b) =>
      b &&
      b.deviceTemplateState === "REMOVED" &&
      !b.activeBackupId &&
      !b.activeBackup
  );

  // Per-mapping Phase 8J decision (never silent DISABLED→ENABLED).
  const perMapping = (existingBiometrics ?? []).filter(Boolean).map((row) => {
    const openJobs =
      hasOpenLifecycleJobsByMappingId instanceof Map
        ? Boolean(hasOpenLifecycleJobsByMappingId.get(row.id))
        : Boolean(hasOpenLifecycleJobsByMappingId?.[row.id]);
    const rowAuth = resolveMemberDeviceAuthorization({
      device,
      registration: {
        ...row,
        member: {
          id: row.memberId,
          branchId: device.branchId,
          memberships: membershipsAfterRenewal,
        },
      },
      at,
    });
    const decision = resolveMembershipSyncAuthorizationDecision({
      currentAuthorizationStatus: row.authorizationStatus || "DISABLED",
      membershipAuthorized: rowAuth.authorized === true,
      mapping: row,
      applyHold: isMappingOnApplyHold(row.id, env),
      hasOpenLifecycleJobs: openJobs || restoreHeld,
    });
    return {
      mappingId: row.id,
      current: row.authorizationStatus,
      desired: decision.authorizationStatus,
      reason: decision.reason,
      preservedEnabled: decision.preservedEnabled,
      upgraded: decision.upgraded,
    };
  });

  // Aggregate: reactivation must never request ENABLE for a DISABLED row.
  const wouldUpgrade = perMapping.some(
    (p) => p.current !== "ENABLED" && p.desired === "ENABLED"
  );
  const shouldEnable = false;
  const preservesPilot = perMapping.some((p) => p.preservedEnabled === true);

  const previousAuth = primary?.authorizationStatus ?? "DISABLED";
  const deviceOperation = !hasTemplate
    ? "NONE"
    : previousAuth === "ENABLED" && preservesPilot
      ? "NONE"
      : previousAuth === "DISABLED"
        ? "NONE"
        : "DISABLE";

  return {
    hasExistingTemplate: hasTemplate,
    mappingCount,
    deviceUserId: primary ? String(primary.deviceUserId) : null,
    mappingId: primary?.id ?? null,
    enrollmentStatus: status.enrollmentStatus,
    // Display stays DISABLED until restore verifies (or preserved ENABLED pilot).
    authorizationStatus: preservesPilot ? "ENABLED" : "DISABLED",
    biometricStatus: preservesPilot ? "ENROLLED" : "DISABLED",
    denialReason: preservesPilot
      ? null
      : status.denialReason ||
        (restoreHeld || templateRemoved
          ? "BIOMETRIC_RESTORE_REQUIRED"
          : "MEMBERSHIP_SYNC_DOES_NOT_ENABLE"),
    shouldReactivate: shouldEnable,
    wouldUpgrade,
    preservesPilot,
    perMapping,
    requiresNewEnrollment: false,
    reusesExistingMapping: hasTemplate,
    createsDuplicateMapping: false,
    deviceOperation,
    restoreHeld,
    templateRemoved,
    missingRestorableBackup,
    membershipAuthorized: deviceAuth?.authorized === true,
    forbiddenApis: [
      "StartEnrollEx",
      "SSR_DelUserTmp",
      "SSR_DeleteEnrollData",
      "SetUserTmpEx",
      "SetUserTmpExStr",
    ],
  };
}

/**
 * Phase 8N.2.6: mappings with an enqueued RENEW_RESTORE are owned by lifecycle.
 * Renewal reactivation must not write authorizationStatus, restore hold, or
 * deviceTemplateState — neither ENABLE nor DISABLE. Lifecycle alone owns those
 * fields (enable after verified SHA readback; fail-closed DISABLE on failure).
 *
 * @param {{
 *   authorizationStatus?: string|null,
 *   restoreRequiredUntilVerified?: boolean|null,
 *   deviceTemplateState?: string|null,
 * }|null|undefined} row
 * @returns {{
 *   action: "skip_no_write",
 *   dbUpdated: false,
 *   skippedForLifecycle: true,
 *   preserved: {
 *     authorizationStatus: string|null,
 *     restoreRequiredUntilVerified: boolean|null,
 *     deviceTemplateState: string|null,
 *   },
 * }}
 */
export function decideLifecycleOwnedRenewalSkip(row) {
  return {
    action: "skip_no_write",
    dbUpdated: false,
    skippedForLifecycle: true,
    preserved: {
      authorizationStatus: row?.authorizationStatus ?? null,
      restoreRequiredUntilVerified:
        row?.restoreRequiredUntilVerified ?? null,
      deviceTemplateState: row?.deviceTemplateState ?? null,
    },
  };
}

/**
 * Split biometric rows into lifecycle-owned (skip, no write) vs reactivation-owned.
 *
 * @param {Array<{ id: string }>} biometrics
 * @param {Set<string>|string[]|null|undefined} skipBiometricIds
 */
export function partitionLifecycleOwnedRenewalMappings(
  biometrics,
  skipBiometricIds
) {
  const skipSet =
    skipBiometricIds instanceof Set
      ? skipBiometricIds
      : new Set(skipBiometricIds || []);
  const skipped = [];
  const remaining = [];
  for (const row of biometrics || []) {
    if (row?.id && skipSet.has(row.id)) {
      skipped.push({ row, decision: decideLifecycleOwnedRenewalSkip(row) });
    } else {
      remaining.push(row);
    }
  }
  return {
    skipped,
    remaining,
    skippedForLifecycle: skipped.length,
  };
}

/**
 * Simulate DB authorization update during renewal sync without device I/O.
 * Template enrollment fields and any templateHash must remain unchanged.
 */
export function applyRenewalAuthorizationDbUpdate({
  biometricRow,
  desiredAuthorizationStatus,
  templateHash = null,
}) {
  if (!biometricRow) {
    return {
      updated: false,
      row: null,
      templateHashUnchanged: true,
      duplicateCreated: false,
    };
  }

  const next = {
    ...biometricRow,
    authorizationStatus: desiredAuthorizationStatus,
    enrollmentStatus: biometricRow.enrollmentStatus,
    deviceUserId: biometricRow.deviceUserId,
    status: biometricRow.status,
  };

  return {
    updated: biometricRow.authorizationStatus !== desiredAuthorizationStatus,
    row: next,
    templateHashBefore: templateHash,
    templateHashAfter: templateHash,
    templateHashUnchanged: true,
    duplicateCreated: false,
  };
}
