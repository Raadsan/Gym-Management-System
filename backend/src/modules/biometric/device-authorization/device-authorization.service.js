import { prisma } from "../../../lib/prisma.js";
import {
  applyLifecycleRenewAuthHold,
  isRestoreRequired,
  loadOpenRenewRestoreHolds,
} from "../lifecycle/lifecycle.auth-hold.js";
import {
  evaluateDeviceUserAuthorization,
  resolveMemberDeviceAuthorization,
} from "./device-authorization.evaluate.js";
import {
  isDeviceAuthApplyEnabled,
  isMemberDeviceSyncEnabled,
} from "./device-authorization.gates.js";
import {
  isMappingOnApplyHold,
  loadOpenLifecycleJobHolds,
  resolveMembershipSyncAuthorizationDecision,
} from "./device-authorization.membership-sync-auth.js";
import {
  getDeviceUserDetailed,
  listDeviceUsersDetailed,
  setDeviceUserEnabled,
} from "./device-authorization.sdk.js";

function httpError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function assertBranchAccess(access, branchId) {
  if (!access?.branchIds) return;
  if (!access.branchIds.includes(branchId)) {
    throw httpError("You cannot manage authorization for this branch", 403);
  }
}

async function getDeviceOrThrow(id, access) {
  const device = await prisma.biometricDevice.findUnique({ where: { id } });
  if (!device) throw httpError("Device not found", 404);
  assertBranchAccess(access, device.branchId);
  return device;
}

async function writeAudit(row) {
  return prisma.deviceAuthorizationAudit.create({ data: row });
}

/**
 * Build desired authorization rows for all mapped users on a device.
 */
export async function buildAuthorizationPlan(device, options = {}) {
  const at = options.at instanceof Date ? options.at : new Date();
  const [memberRows, staffRows] = await Promise.all([
    prisma.memberBiometric.findMany({
      where: { deviceId: device.id },
      select: { deviceUserId: true },
    }),
    prisma.userBiometric.findMany({
      where: { deviceId: device.id },
      select: { deviceUserId: true },
    }),
  ]);

  const ids = new Set([
    ...memberRows.map((r) => String(r.deviceUserId)),
    ...staffRows.map((r) => String(r.deviceUserId)),
  ]);

  const plan = [];
  for (const deviceUserId of [...ids].sort()) {
    const evaluation = await evaluateDeviceUserAuthorization(
      device,
      deviceUserId,
      at
    );
    plan.push({
      deviceUserId,
      personType: evaluation.personType,
      personId: evaluation.personId,
      mappingId: evaluation.mappingId,
      authorized: evaluation.authorized,
      reason: evaluation.reason,
      desiredEnabled: evaluation.authorized === true,
    });
  }
  return plan;
}

/**
 * Dry-run or apply enable/disable reconciliation for one device.
 * Production apply requires ZK_DEVICE_AUTH_SYNC_APPLY=true and options.apply=true.
 */
export async function reconcileDeviceAuthorization(deviceId, access, options = {}) {
  const device = await getDeviceOrThrow(deviceId, access);
  const wantApply = options.apply === true;
  const applyAllowed = isDeviceAuthApplyEnabled();
  const apply = wantApply && applyAllowed;

  const plan = await buildAuthorizationPlan(device, { at: options.at });
  let deviceUsers = [];
  let deviceReadError = null;
  try {
    deviceUsers = await listDeviceUsersDetailed(device);
  } catch (error) {
    deviceReadError = error instanceof Error ? error.message : String(error);
  }

  const byId = new Map(
    deviceUsers.map((u) => [String(u.userId), u])
  );

  const results = [];
  const audits = [];

  for (const row of plan) {
    const onDevice = byId.get(row.deviceUserId) ?? null;
    const previousDeviceEnabled =
      onDevice == null ? null : Boolean(onDevice.enabled);
    const needsChange =
      onDevice != null && previousDeviceEnabled !== row.desiredEnabled;
    const missingOnDevice = onDevice == null;

    let deviceOperation = "NONE";
    let success = true;
    let applied = false;
    let errorMessage = null;
    let newDeviceEnabled = previousDeviceEnabled;

    if (deviceReadError) {
      success = false;
      errorMessage = deviceReadError;
    } else if (missingOnDevice) {
      // Mapped in Gym but absent on device — never auto-enroll.
      success = true;
      errorMessage = "USER_NOT_ON_DEVICE";
      deviceOperation = "NONE";
    } else if (!needsChange) {
      deviceOperation = "NONE";
    } else if (!apply) {
      deviceOperation = row.desiredEnabled ? "ENABLE" : "DISABLE";
      // Preview only
    } else {
      deviceOperation = row.desiredEnabled ? "ENABLE" : "DISABLE";
      try {
        const sdk = await setDeviceUserEnabled(
          device,
          row.deviceUserId,
          row.desiredEnabled
        );
        applied = true;
        newDeviceEnabled =
          sdk.enabled == null ? row.desiredEnabled : Boolean(sdk.enabled);
        if (newDeviceEnabled !== row.desiredEnabled) {
          success = false;
          errorMessage = "DEVICE_STATE_MISMATCH_AFTER_SSR_EnableUser";
        }
      } catch (error) {
        success = false;
        applied = true;
        errorMessage = error instanceof Error ? error.message : String(error);
      }
    }

    const unchanged =
      !deviceReadError &&
      !missingOnDevice &&
      previousDeviceEnabled === row.desiredEnabled;

    const item = {
      ...row,
      previousDeviceEnabled,
      newDeviceEnabled: unchanged
        ? previousDeviceEnabled
        : apply
          ? newDeviceEnabled
          : row.desiredEnabled,
      deviceOperation,
      success,
      applied,
      errorMessage,
      unchanged,
      previewOnly: !apply,
    };
    results.push(item);

    // Audit only when a device write was attempted or the device could not be read.
    // Dry-run / unchanged states do not create audit rows.
    const shouldAudit =
      Boolean(deviceReadError) || (applied && (needsChange || !success));

    if (shouldAudit) {
      const audit = await writeAudit({
        deviceId: device.id,
        deviceUserId: row.deviceUserId,
        personType: row.personType,
        personId: row.personId,
        previousAuthorized: null,
        newAuthorized: row.authorized,
        previousDeviceEnabled,
        newDeviceEnabled: item.newDeviceEnabled,
        reason:
          row.reason ||
          (row.authorized ? "AUTHORIZED" : "UNAUTHORIZED"),
        deviceOperation,
        success,
        applied,
        errorMessage,
      });
      audits.push(audit);
    }
  }

  // Unknown device users (on device, not in Gym) — never authorize; never auto-disable unless apply + explicit policy.
  // Approval boundary: do not bulk-disable unknowns during this phase.
  const known = new Set(plan.map((p) => p.deviceUserId));
  const unknowns = deviceUsers
    .filter((u) => !known.has(String(u.userId)))
    .map((u) => ({
      deviceUserId: String(u.userId),
      personType: "UNKNOWN",
      personId: null,
      authorized: false,
      reason: "BIOMETRIC_NOT_REGISTERED",
      desiredEnabled: false,
      previousDeviceEnabled: Boolean(u.enabled),
      newDeviceEnabled: Boolean(u.enabled),
      deviceOperation: "NONE",
      success: true,
      applied: false,
      errorMessage: "UNKNOWN_DEVICE_USER_LEFT_UNCHANGED",
      unchanged: true,
      previewOnly: !apply,
    }));

  return {
    deviceId: device.id,
    deviceName: device.name,
    applyRequested: wantApply,
    applyAllowed,
    applied: apply,
    deviceReadError,
    summary: {
      mapped: results.length,
      needingChange: results.filter((r) => !r.unchanged && !r.errorMessage).length,
      appliedOps: results.filter((r) => r.applied && r.success).length,
      failedOps: results.filter((r) => !r.success).length,
      missingOnDevice: results.filter((r) => r.errorMessage === "USER_NOT_ON_DEVICE").length,
      unknownOnDevice: unknowns.length,
      audits: audits.length,
    },
    items: results,
    unknownDeviceUsers: unknowns,
    audits,
  };
}

export async function getDeviceAuthorizationStatus(deviceId, access) {
  const device = await getDeviceOrThrow(deviceId, access);
  const plan = await buildAuthorizationPlan(device);
  let deviceUsers = [];
  let deviceReadError = null;
  try {
    deviceUsers = await listDeviceUsersDetailed(device);
  } catch (error) {
    deviceReadError = error instanceof Error ? error.message : String(error);
  }
  const byId = new Map(deviceUsers.map((u) => [String(u.userId), u]));

  const authorized = [];
  const unauthorized = [];
  for (const row of plan) {
    const onDevice = byId.get(row.deviceUserId);
    const entry = {
      ...row,
      deviceEnabled: onDevice == null ? null : Boolean(onDevice.enabled),
      onDevice: Boolean(onDevice),
    };
    if (row.authorized) authorized.push(entry);
    else unauthorized.push(entry);
  }

  return {
    device: {
      id: device.id,
      name: device.name,
      serialNumber: device.serialNumber,
      status: device.status,
      connectionMode: device.connectionMode,
      ipAddress: device.ipAddress,
      port: device.port,
    },
    applyEnabled: isDeviceAuthApplyEnabled(),
    deviceReadError,
    authorized,
    unauthorized,
    unknownDeviceUsers: deviceUsers
      .filter((u) => !plan.some((p) => p.deviceUserId === String(u.userId)))
      .map((u) => ({
        deviceUserId: String(u.userId),
        name: u.name,
        enabled: Boolean(u.enabled),
        personType: "UNKNOWN",
        authorized: false,
        reason: "BIOMETRIC_NOT_REGISTERED",
      })),
  };
}

export async function listAuthorizationAudits(deviceId, access, query = {}) {
  await getDeviceOrThrow(deviceId, access);
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  const where = { deviceId };
  if (query.success === true || query.success === false) where.success = query.success;
  if (query.failedOnly) where.success = false;

  const [total, items] = await Promise.all([
    prisma.deviceAuthorizationAudit.count({ where }),
    prisma.deviceAuthorizationAudit.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

/**
 * Soft queue hook for future event-driven sync. No-op unless apply+scheduler enabled.
 */
export function requestDeviceAuthorizationReconcile(deviceId, reason = "event") {
  if (!isDeviceAuthApplyEnabled()) {
    console.info(
      "[device-auth]",
      JSON.stringify({
        event: "reconcile_skipped_apply_disabled",
        deviceId,
        reason,
      })
    );
    return;
  }
  console.info(
    "[device-auth]",
    JSON.stringify({
      event: "reconcile_requested",
      deviceId,
      reason,
      note: "Scheduler/manual apply must run; this hook does not bulk-write by itself",
    })
  );
}

const memberAuthInclude = {
  memberships: {
    include: { payments: true, plan: { select: { id: true, name: true } } },
  },
  branch: { select: { id: true, branchName: true, branchCode: true } },
};

/**
 * Synchronize DB `MemberBiometric.authorizationStatus` (ENABLED / DISABLED)
 * for one or more members without deleting templates or altering registration
 * `status` (ACTIVE / INACTIVE). Does not touch physical devices.
 *
 * Phase 8J: membership status sync may DISABLE when membership/gates require
 * it, but never upgrades DISABLED → ENABLED. Enabling is reserved for
 * approved lifecycle/enrollment/restore workflows.
 *
 * @param {string[]} memberIds
 * @param {Date} [at]
 */
export async function syncMemberBiometricAuthorizationDb(
  memberIds,
  at = new Date()
) {
  const uniqueIds = [...new Set((memberIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) return { updated: 0, members: 0 };

  const mappings = await prisma.memberBiometric.findMany({
    where: { memberId: { in: uniqueIds } },
    include: {
      device: true,
      member: { include: memberAuthInclude },
      activeBackup: true,
    },
  });

  const mappingIds = mappings.map((m) => m.id);
  const [lifecycleHolds, openJobHolds] = await Promise.all([
    loadOpenRenewRestoreHolds(prisma, mappingIds),
    loadOpenLifecycleJobHolds(prisma, mappingIds),
  ]);

  let updated = 0;
  for (const registration of mappings) {
    const evaluation = resolveMemberDeviceAuthorization({
      device: registration.device,
      registration,
      at,
    });
    const decision = resolveMembershipSyncAuthorizationDecision({
      currentAuthorizationStatus: registration.authorizationStatus,
      membershipAuthorized: evaluation.authorized === true,
      mapping: registration,
      applyHold: isMappingOnApplyHold(registration.id),
      hasOpenLifecycleJobs:
        openJobHolds.has(registration.id) ||
        lifecycleHolds.has(registration.id),
    });
    const desiredAuthStatus = decision.authorizationStatus;
    if (registration.authorizationStatus !== desiredAuthStatus) {
      await prisma.memberBiometric.update({
        where: { id: registration.id },
        data: { authorizationStatus: desiredAuthStatus },
      });
      updated += 1;
    }
  }

  return { updated, members: uniqueIds.length };
}

/**
 * Sync biometric authorizationStatus (DB) and device Enabled flag for one
 * member's MemberBiometric mappings only.
 * Never touches staff (UserBiometric) or unknown device users.
 * Never deletes templates or modifies historical attendance/payment records.
 * Backend attendance authorization remains authoritative.
 *
 * Phase 8J: membership_active_sync / boot catch-up / expiry sync never upgrade
 * DISABLED → ENABLED. Hard blocks (APPLY_HOLD, restore, UNKNOWN/REMOVED, open
 * lifecycle jobs) force DISABLED. Already-ENABLED pilots stay ENABLED only when
 * membership remains authorized and no hard block applies.
 *
 * @param {string} memberId
 * @param {{ reason?: string, at?: Date, apply?: boolean }} [options]
 */
export async function syncMemberDeviceUsers(memberId, options = {}) {
  const at = options.at instanceof Date ? options.at : new Date();
  const reasonTag = options.reason || "member_device_sync";
  const apply =
    options.apply !== false && isMemberDeviceSyncEnabled();

  const mappings = await prisma.memberBiometric.findMany({
    where: { memberId },
    include: {
      device: true,
      member: { include: memberAuthInclude },
      activeBackup: true,
    },
  });

  const items = [];
  let dbUpdated = 0;

  const mappingIds = mappings.map((m) => m.id);
  const [lifecycleHolds, openJobHolds] = await Promise.all([
    loadOpenRenewRestoreHolds(prisma, mappingIds),
    loadOpenLifecycleJobHolds(prisma, mappingIds),
  ]);

  for (const registration of mappings) {
    const device = registration.device;
    const evaluation = await evaluateDeviceUserAuthorization(
      device,
      registration.deviceUserId,
      at
    );

    // Defensive: only MEMBER rows from this mapping path.
    if (evaluation.personType !== "MEMBER") {
      items.push({
        mappingId: registration.id,
        deviceId: device.id,
        deviceUserId: String(registration.deviceUserId),
        skipped: true,
        errorMessage: "NOT_MEMBER_MAPPING",
      });
      continue;
    }

    const onHold = lifecycleHolds.has(registration.id);
    const openJobs =
      openJobHolds.has(registration.id) || onHold;
    // Membership sync path: never auto-ENABLE. Lifecycle restore hold still
    // applied for explicit enable-style callers via applyLifecycleRenewAuthHold.
    const syncDecision = resolveMembershipSyncAuthorizationDecision({
      currentAuthorizationStatus: registration.authorizationStatus,
      membershipAuthorized: evaluation.authorized === true,
      mapping: registration,
      applyHold: isMappingOnApplyHold(registration.id),
      hasOpenLifecycleJobs: openJobs,
    });
    // Belt-and-suspenders: also run renew hold against desired sync outcome
    // so restore/REMOVED/APPLY_HOLD never slip through.
    const held = applyLifecycleRenewAuthHold({
      desiredAuthorized: syncDecision.authorized === true,
      hasOpenRenewRestore: onHold,
      hasOpenLifecycleJobs: openJobs,
      applyHold: isMappingOnApplyHold(registration.id),
      restoreRequired: isRestoreRequired(registration),
      mapping: registration,
      backup: registration.activeBackup ?? null,
    });
    const desiredEnabled = held.authorized && syncDecision.authorized;
    const desiredAuthStatus =
      desiredEnabled && syncDecision.authorizationStatus === "ENABLED"
        ? "ENABLED"
        : "DISABLED";
    const enrollmentStatus = registration.enrollmentStatus || "ENROLLED";

    // Persist DISABLE / preserve ENABLED only — never silent DISABLED→ENABLED.
    if (registration.authorizationStatus !== desiredAuthStatus) {
      await prisma.memberBiometric.update({
        where: { id: registration.id },
        data: { authorizationStatus: desiredAuthStatus },
      });
      dbUpdated += 1;
    }

    if (!apply) {
      items.push({
        mappingId: registration.id,
        deviceId: device.id,
        deviceName: device.name,
        deviceUserId: String(registration.deviceUserId),
        enrollmentStatus,
        authorizationStatus: desiredAuthStatus,
        authorized: desiredEnabled,
        reason: held.reason || syncDecision.reason || evaluation.reason,
        lifecycleHold: held.lifecycleHold,
        syncDoesNotEnable:
          syncDecision.reason === "MEMBERSHIP_SYNC_DOES_NOT_ENABLE",
        desiredEnabled,
        deviceOperation: "NONE",
        success: true,
        applied: false,
        unchanged: true,
        skipped: true,
        errorMessage: null,
      });
      continue;
    }

    let previousDeviceEnabled = null;
    let newDeviceEnabled = null;
    let deviceOperation = "NONE";
    let success = true;
    let applied = false;
    let errorMessage = null;
    let unchanged = false;

    if (device.status !== "ACTIVE" || device.connectionMode !== "TCP" || !device.ipAddress) {
      success = false;
      errorMessage =
        device.status !== "ACTIVE"
          ? "DEVICE_INACTIVE"
          : "DEVICE_NOT_TCP_OR_MISSING_IP";
      await writeAudit({
        deviceId: device.id,
        deviceUserId: String(registration.deviceUserId),
        personType: "MEMBER",
        personId: memberId,
        previousAuthorized: null,
        newAuthorized: desiredEnabled,
        previousDeviceEnabled: null,
        newDeviceEnabled: null,
        reason: evaluation.reason || reasonTag,
        deviceOperation: "NONE",
        success: false,
        applied: false,
        errorMessage,
      });
      items.push({
        mappingId: registration.id,
        deviceId: device.id,
        deviceUserId: String(registration.deviceUserId),
        enrollmentStatus,
        authorizationStatus: desiredAuthStatus,
        authorized: desiredEnabled,
        reason: evaluation.reason,
        desiredEnabled,
        success: false,
        applied: false,
        errorMessage,
      });
      continue;
    }

    try {
      const before = await getDeviceUserDetailed(device, registration.deviceUserId);
      previousDeviceEnabled = Boolean(before.enabled);
      if (previousDeviceEnabled === desiredEnabled) {
        unchanged = true;
        newDeviceEnabled = previousDeviceEnabled;
        deviceOperation = "NONE";
      } else {
        deviceOperation = desiredEnabled ? "ENABLE" : "DISABLE";
        const sdk = await setDeviceUserEnabled(
          device,
          registration.deviceUserId,
          desiredEnabled
        );
        applied = true;
        const verified = await getDeviceUserDetailed(
          device,
          registration.deviceUserId
        );
        newDeviceEnabled = Boolean(verified.enabled);
        if (sdk.enabled != null && Boolean(sdk.enabled) !== desiredEnabled) {
          success = false;
          errorMessage = "DEVICE_STATE_MISMATCH_AFTER_SSR_EnableUser";
        } else if (newDeviceEnabled !== desiredEnabled) {
          success = false;
          errorMessage = "DEVICE_STATE_MISMATCH_AFTER_READBACK";
        }
      }
    } catch (error) {
      success = false;
      errorMessage = error instanceof Error ? error.message : String(error);
      if (deviceOperation === "NONE" && previousDeviceEnabled !== desiredEnabled) {
        deviceOperation = desiredEnabled ? "ENABLE" : "DISABLE";
      }
    }

    if (!unchanged || !success) {
      await writeAudit({
        deviceId: device.id,
        deviceUserId: String(registration.deviceUserId),
        personType: "MEMBER",
        personId: memberId,
        previousAuthorized: null,
        newAuthorized: desiredEnabled,
        previousDeviceEnabled,
        newDeviceEnabled,
        reason: evaluation.reason || reasonTag,
        deviceOperation,
        success,
        applied,
        errorMessage,
      });
    }

    items.push({
      mappingId: registration.id,
      deviceId: device.id,
      deviceName: device.name,
      deviceUserId: String(registration.deviceUserId),
      enrollmentStatus,
      authorizationStatus: desiredAuthStatus,
      authorized: desiredEnabled,
      reason: evaluation.reason,
      desiredEnabled,
      previousDeviceEnabled,
      newDeviceEnabled,
      deviceOperation,
      success,
      applied,
      unchanged,
      errorMessage,
    });
  }

  if (!apply) {
    console.info(
      "[member-device-sync]",
      JSON.stringify({
        event: "skipped_device_disabled_db_synced",
        memberId,
        reason: reasonTag,
        dbUpdated,
      })
    );
    return {
      memberId,
      applied: false,
      skipped: true,
      reason: reasonTag,
      dbUpdated,
      items,
      disclaimer:
        "SSR_EnableUser does not guarantee local fingerprint rejection on K40 Pro FW 8.0.4.3. Backend attendance authorization is authoritative.",
    };
  }

  console.info(
    "[member-device-sync]",
    JSON.stringify({
      event: "member_sync_complete",
      memberId,
      reason: reasonTag,
      mappings: items.length,
      dbUpdated,
      appliedOps: items.filter((i) => i.applied && i.success).length,
      failedOps: items.filter((i) => i.success === false).length,
      unchanged: items.filter((i) => i.unchanged).length,
    })
  );

  const failedOps = items.filter((i) => i.success === false).length;
  const appliedOps = items.filter((i) => i.applied && i.success).length;
  const success = failedOps === 0;

  return {
    memberId,
    applied: true,
    skipped: false,
    success,
    reason: reasonTag,
    dbUpdated,
    appliedOps,
    failedOps,
    items,
    disclaimer:
      "SSR_EnableUser does not guarantee local fingerprint rejection on K40 Pro FW 8.0.4.3. Backend attendance authorization is authoritative.",
  };
}

/**
 * After membership status sync / boot catch-up: synchronize biometric
 * authorizationStatus and device Enabled flags for enrolled members.
 * Retries recent failed MEMBER audits. Never deletes fingerprint templates.
 *
 * Phase 8J: this path never upgrades DISABLED → ENABLED. It may DISABLE when
 * membership is invalid or hard blocks apply, and may preserve an already
 * ENABLED mapping (e.g. verified pilot) when still authorized.
 */
export async function syncExpiredMembersDeviceAccess(at = new Date()) {
  const deviceSyncEnabled = isMemberDeviceSyncEnabled();

  const mappings = await prisma.memberBiometric.findMany({
    where: { status: "ACTIVE" },
    select: { memberId: true, authorizationStatus: true },
  });

  const authByMember = new Map();
  for (const m of mappings) {
    const list = authByMember.get(m.memberId) ?? [];
    list.push(m.authorizationStatus);
    authByMember.set(m.memberId, list);
  }

  const results = [];
  for (const [memberId, currentAuthStatuses] of authByMember.entries()) {
    const evaluationProbe = await prisma.memberBiometric.findFirst({
      where: { memberId, status: "ACTIVE" },
      include: {
        device: true,
        member: { include: memberAuthInclude },
      },
    });
    if (!evaluationProbe) continue;

    const evaluation = await evaluateDeviceUserAuthorization(
      evaluationProbe.device,
      evaluationProbe.deviceUserId,
      at
    );

    const hasDisabledMapping = currentAuthStatuses.some(
      (s) => s !== "ENABLED"
    );

    // Skip unchanged authorized members to avoid unnecessary device TCP I/O.
    if (evaluation.authorized && !hasDisabledMapping) continue;

    const result = await syncMemberDeviceUsers(memberId, {
      reason: evaluation.authorized
        ? "membership_active_sync"
        : evaluation.reason || "membership_expired_sync",
      at,
      apply: deviceSyncEnabled,
    });
    results.push(result);
  }

  if (!deviceSyncEnabled) {
    return { skipped: true, members: results.length, results };
  }

  // Retry recent offline/failed MEMBER syncs (last 48h).
  const since = new Date(at.getTime() - 48 * 60 * 60 * 1000);
  const failed = await prisma.deviceAuthorizationAudit.findMany({
    where: {
      personType: "MEMBER",
      success: false,
      createdAt: { gte: since },
      personId: { not: null },
    },
    select: { personId: true },
    distinct: ["personId"],
  });
  for (const row of failed) {
    if (!row.personId) continue;
    if (results.some((r) => r.memberId === row.personId)) continue;
    const result = await syncMemberDeviceUsers(row.personId, {
      reason: "member_device_sync_retry",
      at,
      apply: true,
    });
    results.push(result);
  }

  return {
    skipped: false,
    members: results.length,
    results,
  };
}
