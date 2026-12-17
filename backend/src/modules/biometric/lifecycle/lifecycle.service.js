import { calendarDate } from "../attendance/attendance.helpers.js";
import { paymentStatus, sumPayments } from "../../../utils/membershipCalcs.js";
import { writeLifecycleAudit } from "./lifecycle.audit.js";
import {
  buildEncryptedFingersFromPlain,
  decryptAndVerifyBackupFingers,
  loadLifecycleEncryptionKey,
} from "./lifecycle.crypto.js";
import {
  isBiometricLifecycleApplyEnabled,
  isBiometricLifecycleEnabled,
} from "./lifecycle.gates.js";
import {
  isStrictLifecycleDryRun,
  simulateStrictLifecycleDryRun,
} from "./lifecycle.strict-dry-run.js";
import {
  allowlistedFingerIndexes,
  resolveLifecycleHwAllowlist,
} from "./lifecycle.hardware-allowlist.js";
import {
  backupIdentityMatches,
  expireIdempotencyKey,
  fingerIndexesFromBackup,
  isRestorableBackup,
  isStaffMapping,
  isVerifiedBackup,
  normalizeLifecycleJobMode,
  renewIdempotencyKey,
} from "./lifecycle.orchestration.js";
import {
  evaluateRenewRestoreMappingEligibility,
  evaluateRenewRestoreMembershipGates,
  isOpenLifecycleJobBlocking,
  RENEW_RESTORE_BLOCK,
} from "./lifecycle.renew-restore-eligibility.js";
import {
  evaluateExpireDeleteMappingEligibility,
  evaluateExpireDeleteMembershipGates,
  isOpenExpireJobBlocking,
  EXPIRE_DELETE_BLOCK,
} from "./lifecycle.expire-delete-eligibility.js";
import {
  filterMemberIdsForLifecycleScope,
  isLifecyclePilotOnlyMode,
  isMemberCodeInLifecycleScope,
} from "./lifecycle.pilot.js";
import { getProductionApplyHoldMappingIds } from "./lifecycle.hardware-allowlist.js";

function jobModeFromEnv(env = process.env) {
  return isBiometricLifecycleApplyEnabled(env) ? "apply" : "dry";
}

function membershipFullyPaid(membership) {
  if (!membership) return false;
  const paid = sumPayments(membership.payments);
  return paymentStatus(membership.totalAmount, paid) === "PAID";
}

function membershipValidNow(membership, at = new Date()) {
  if (!membership) return false;
  if (membership.status !== "ACTIVE") return false;
  const today = calendarDate(at);
  const start = calendarDate(membership.startDate);
  const expiry = calendarDate(membership.expiryDate);
  if (today < start || today > expiry) return false;
  return true;
}

/**
 * Create an encrypted backup row from plaintext fingers (lab/tests only).
 * Does not touch the device.
 */
export async function storeVerifiedBackup(db, {
  memberBiometric,
  device,
  plainFingers,
  key = loadLifecycleEncryptionKey(),
  markActive = true,
}) {
  if (isStaffMapping(memberBiometric)) {
    const err = new Error("Staff / UserBiometric mappings are never backed up by lifecycle");
    err.code = "STAFF_FORBIDDEN";
    throw err;
  }
  const built = buildEncryptedFingersFromPlain(plainFingers, key);
  const backup = await db.memberBiometricTemplateBackup.create({
    data: {
      memberBiometricId: memberBiometric.id,
      deviceId: device.id,
      deviceUserId: String(memberBiometric.deviceUserId),
      deviceSerialNumber: String(device.serialNumber || ""),
      fingerIndexes: built.fingerIndexes,
      encryptedFingers: built.encryptedFingers,
      envelopeChecksum: built.envelopeChecksum,
      status: "VERIFIED",
      verifiedAt: new Date(),
    },
  });
  if (markActive) {
    await db.memberBiometric.update({
      where: { id: memberBiometric.id },
      data: { activeBackupId: backup.id },
    });
  }
  await writeLifecycleAudit(db, {
    memberBiometricId: memberBiometric.id,
    deviceId: device.id,
    deviceUserId: memberBiometric.deviceUserId,
    backupId: backup.id,
    operation: "BACKUP_VERIFY",
    success: true,
    applied: false,
    dryRun: true,
    detail: JSON.stringify({ fingerIndexes: built.fingerIndexes }),
  });
  return backup;
}

/**
 * Re-verify an existing STORED/VERIFIED backup checksum without COM.
 */
export async function verifyExistingBackup(db, backupId, env = process.env) {
  const backup = await db.memberBiometricTemplateBackup.findUniqueOrThrow({
    where: { id: backupId },
  });
  try {
    decryptAndVerifyBackupFingers(backup, loadLifecycleEncryptionKey(env));
  } catch (error) {
    await db.memberBiometricTemplateBackup.update({
      where: { id: backupId },
      data: { status: "INVALID" },
    });
    await writeLifecycleAudit(db, {
      memberBiometricId: backup.memberBiometricId,
      deviceId: backup.deviceId,
      deviceUserId: backup.deviceUserId,
      backupId: backup.id,
      operation: "BACKUP_VERIFY",
      success: false,
      applied: false,
      dryRun: true,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
  const updated = await db.memberBiometricTemplateBackup.update({
    where: { id: backupId },
    data: { status: "VERIFIED", verifiedAt: new Date() },
  });
  await db.memberBiometric.update({
    where: { id: backup.memberBiometricId },
    data: { activeBackupId: backup.id },
  });
  await writeLifecycleAudit(db, {
    memberBiometricId: backup.memberBiometricId,
    deviceId: backup.deviceId,
    deviceUserId: backup.deviceUserId,
    backupId: backup.id,
    operation: "BACKUP_VERIFY",
    success: true,
    applied: false,
    dryRun: true,
    detail: "checksum_ok",
  });
  return updated;
}

async function createJobIdempotent(db, data) {
  try {
    return await db.biometricLifecycleJob.create({ data });
  } catch (error) {
    if (error?.code === "P2002") {
      return db.biometricLifecycleJob.findUnique({
        where: { idempotencyKey: data.idempotencyKey },
      });
    }
    throw error;
  }
}

/**
 * Enqueue EXPIRE_DELETE for each MemberBiometric of newly expired members.
 * Never touches UserBiometric. Idempotent per mapping + calendar day.
 * Phase 8M: pilot scope, APPLY_HOLD, open-job, backup integrity gates.
 */
export async function enqueueExpireDeleteJobs(db, {
  memberIds = [],
  at = new Date(),
  env = process.env,
  mode: modeOverride,
} = {}) {
  if (!isBiometricLifecycleEnabled(env)) {
    return { skipped: true, reason: "LIFECYCLE_DISABLED", enqueued: [] };
  }
  if (isStrictLifecycleDryRun(env)) {
    const simulation = await simulateStrictLifecycleDryRun(db, {
      env,
      expireMemberIds: memberIds,
      at,
    });
    return {
      skipped: false,
      strictDryRun: true,
      enqueued: [],
      plans: simulation.plans.filter((p) => p.type === "EXPIRE_DELETE"),
      simulation,
      mode: "strict_dry_run",
    };
  }
  let ids = [...new Set((memberIds || []).filter(Boolean))];
  if (!ids.length) return { skipped: false, enqueued: [] };

  // Resolve member codes for pilot scope filtering (fail closed for others).
  const memberCodeById = new Map();
  if (db?.member?.findMany) {
    const members = await db.member.findMany({
      where: { id: { in: ids } },
      select: { id: true, memberCode: true },
    });
    for (const m of members) {
      memberCodeById.set(m.id, m.memberCode);
    }
  }
  if (isLifecyclePilotOnlyMode(env)) {
    ids = filterMemberIdsForLifecycleScope(ids, memberCodeById, env);
    if (!ids.length) {
      return {
        skipped: true,
        reason: EXPIRE_DELETE_BLOCK.PILOT_SCOPE_EXCLUDED,
        enqueued: [],
        pilotOnly: true,
      };
    }
  }

  const day = calendarDate(at);
  const mode = normalizeLifecycleJobMode(modeOverride ?? jobModeFromEnv(env));
  const applyHoldIds = new Set(getProductionApplyHoldMappingIds(env));
  const mappings = await db.memberBiometric.findMany({
    where: { memberId: { in: ids } },
    include: { activeBackup: true, device: true, member: { select: { memberCode: true } } },
  });

  // Memberships per member for EXPIRED / renewed gates.
  const membershipsByMember = new Map();
  if (db?.membership?.findMany && ids.length) {
    const memberships = await db.membership.findMany({
      where: { memberId: { in: ids } },
      select: { id: true, memberId: true, status: true },
    });
    for (const row of memberships) {
      const list = membershipsByMember.get(row.memberId) || [];
      list.push(row);
      membershipsByMember.set(row.memberId, list);
    }
  }

  const openJobsByMapping = new Map();
  if (db?.biometricLifecycleJob?.findMany && mappings.length) {
    const openRows = await db.biometricLifecycleJob.findMany({
      where: {
        memberBiometricId: { in: mappings.map((m) => m.id) },
        status: { in: ["PENDING", "RUNNING", "PENDING_DEVICE_OFFLINE"] },
      },
      select: {
        memberBiometricId: true,
        type: true,
        status: true,
        id: true,
        idempotencyKey: true,
      },
    });
    for (const row of openRows) {
      if (!isOpenExpireJobBlocking(row)) continue;
      const list = openJobsByMapping.get(row.memberBiometricId) || [];
      list.push(row);
      openJobsByMapping.set(row.memberBiometricId, list);
    }
  }

  let encryptionKey = null;
  let cryptoKeyAvailable = false;
  try {
    encryptionKey = loadLifecycleEncryptionKey(env);
    cryptoKeyAvailable = Boolean(encryptionKey);
  } catch {
    encryptionKey = null;
    cryptoKeyAvailable = false;
  }

  const enqueued = [];
  const skippedMappings = [];
  for (const mapping of mappings) {
    if (isStaffMapping(mapping)) continue;
    const memberCode =
      mapping.member?.memberCode ||
      mapping.memberCode ||
      memberCodeById.get(mapping.memberId) ||
      null;
    mapping.memberCode = memberCode;

    const membershipGates = evaluateExpireDeleteMembershipGates({
      memberships: membershipsByMember.get(mapping.memberId) || [],
      lifecycleEnabled: true,
      memberCode,
      env,
    });
    if (!membershipGates.allowed) {
      skippedMappings.push({
        mappingId: mapping.id,
        reason: membershipGates.reason,
      });
      continue;
    }

    const backup =
      mapping.activeBackup ||
      (await db.memberBiometricTemplateBackup.findFirst({
        where: {
          memberBiometricId: mapping.id,
          status: { in: ["VERIFIED", "DELETED_ON_DEVICE", "RESTORED"] },
        },
        orderBy: { createdAt: "desc" },
      }));

    let backupDecryptOk = null;
    if (!cryptoKeyAvailable) {
      // Fail closed: cannot verify backup integrity without the lifecycle key.
      backupDecryptOk = null;
    } else if (backup && encryptionKey) {
      try {
        decryptAndVerifyBackupFingers(backup, encryptionKey);
        backupDecryptOk = true;
      } catch {
        backupDecryptOk = false;
      }
    }

    // Open job policy:
    // - Any non-EXPIRE open job blocks.
    // - An open EXPIRE_DELETE with a *different* day/mode key blocks.
    // - Same idempotency key falls through to createJobIdempotent (no duplicate).
    const openForMapping = openJobsByMapping.get(mapping.id) || [];
    const desiredExpireKey = expireIdempotencyKey(mapping.id, day, mode);
    const openExpire = openForMapping.filter(
      (j) => String(j.type || "") === "EXPIRE_DELETE"
    );
    const openOther = openForMapping.filter(
      (j) => String(j.type || "") !== "EXPIRE_DELETE"
    );
    const hasConflictingOpenExpire = openExpire.some(
      (j) => String(j.idempotencyKey || "") !== desiredExpireKey
    );
    const hasOpenLifecycleJob =
      openOther.length > 0 || hasConflictingOpenExpire;

    const eligibility = evaluateExpireDeleteMappingEligibility({
      mapping,
      backup,
      device: mapping.device,
      applyHold: applyHoldIds.has(String(mapping.id)),
      hasOpenLifecycleJob,
      backupDecryptOk,
      cryptoKeyAvailable,
      env,
    });

    if (!eligibility.eligible) {
      skippedMappings.push({
        mappingId: mapping.id,
        reason: eligibility.reason,
      });
      await writeLifecycleAudit(db, {
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: mapping.deviceUserId,
        backupId: backup?.id ?? null,
        operation: "SKIP",
        success: false,
        applied: false,
        dryRun: true,
        detail: eligibility.reason,
        errorMessage: eligibility.reason,
      });
      // Ensure auth stays DISABLED when we refuse delete for safety.
      if (
        mapping.authorizationStatus !== "DISABLED" &&
        eligibility.reason !== EXPIRE_DELETE_BLOCK.STAFF_FORBIDDEN
      ) {
        await db.memberBiometric.update({
          where: { id: mapping.id },
          data: { authorizationStatus: "DISABLED" },
        });
      }
      continue;
    }

    // Durable: keep auth DISABLED before any hardware attempt.
    if (mapping.authorizationStatus !== "DISABLED") {
      await db.memberBiometric.update({
        where: { id: mapping.id },
        data: { authorizationStatus: "DISABLED" },
      });
    }

    const job = await createJobIdempotent(db, {
      type: "EXPIRE_DELETE",
      status: "PENDING",
      memberId: mapping.memberId,
      memberBiometricId: mapping.id,
      backupId: backup?.id ?? null,
      deviceId: mapping.deviceId,
      idempotencyKey: expireIdempotencyKey(mapping.id, day, mode),
      nextAttemptAt: new Date(),
      resultJson: { mode, dryRun: mode === "dry", pilotOnly: isLifecyclePilotOnlyMode(env) },
    });
    if (job) enqueued.push(job);
  }
  return {
    skipped: false,
    enqueued,
    skippedMappings,
    mode,
    pilotOnly: isLifecyclePilotOnlyMode(env),
  };
}

/**
 * Enqueue RENEW_RESTORE only when membership is valid + fully paid and a
 * restorable backup exists. Leaves authorization DISABLED until restore verify.
 */
export async function enqueueRenewRestoreJobs(db, {
  memberId,
  renewedMembership,
  at = new Date(),
  env = process.env,
  mode: modeOverride,
} = {}) {
  if (!isBiometricLifecycleEnabled(env)) {
    return { skipped: true, reason: "LIFECYCLE_DISABLED", enqueued: [], usedLifecycle: false };
  }
  if (!memberId || !renewedMembership) {
    return { skipped: true, reason: "MISSING_INPUT", enqueued: [], usedLifecycle: false };
  }

  // Phase 8M: pilot-only mode cannot restore non-allowlisted members.
  if (isLifecyclePilotOnlyMode(env) && db?.member?.findUnique) {
    const member = await db.member.findUnique({
      where: { id: memberId },
      select: { memberCode: true },
    });
    if (!isMemberCodeInLifecycleScope(member?.memberCode, env)) {
      return {
        skipped: true,
        reason: "PILOT_SCOPE_EXCLUDED",
        enqueued: [],
        usedLifecycle: false,
        pilotOnly: true,
      };
    }
  }

  if (isStrictLifecycleDryRun(env)) {
    const simulation = await simulateStrictLifecycleDryRun(db, {
      env,
      renewals: [{ memberId, renewedMembership }],
      at,
    });
    const renewPlans = simulation.plans.filter((p) => p.type === "RENEW_RESTORE");
    const blocked = renewPlans.find((p) => p.status === "SKIPPED");
    return {
      skipped: Boolean(blocked && renewPlans.every((p) => p.status === "SKIPPED")),
      reason: blocked?.reason || null,
      strictDryRun: true,
      enqueued: [],
      plans: renewPlans,
      simulation,
      usedLifecycle: true,
      mode: "strict_dry_run",
      fullyPaid: renewPlans[0]?.fullyPaid,
      valid: renewPlans[0]?.valid,
    };
  }

  // Prefer membership with payments relation so FULLY PAID is authoritative.
  let membership = renewedMembership;
  if (!Array.isArray(membership.payments) && db?.membership?.findUnique) {
    const reloaded = await db.membership.findUnique({
      where: { id: membership.id },
      include: { payments: true },
    });
    if (reloaded) membership = reloaded;
  }

  const membershipGates = evaluateRenewRestoreMembershipGates({
    renewedMembership: membership,
    lifecycleEnabled: true, // caller already gated ENABLED
    at,
  });
  const fullyPaid = membershipFullyPaid(membership);
  const valid = membershipValidNow(membership, at);
  if (!membershipGates.allowed) {
    return {
      skipped: true,
      reason: membershipGates.reason,
      enqueued: [],
      usedLifecycle: false,
      fullyPaid,
      valid,
    };
  }

  const mode = normalizeLifecycleJobMode(modeOverride ?? jobModeFromEnv(env));
  const allowlist = resolveLifecycleHwAllowlist(env);
  const applyHoldIds = new Set(getProductionApplyHoldMappingIds(env));
  const mappings = await db.memberBiometric.findMany({
    where: { memberId },
    include: { activeBackup: true, device: true },
  });

  // Optional memberCode for allowlist identity (mocks may omit Member).
  if (db?.member?.findUnique) {
    const member = await db.member.findUnique({
      where: { id: memberId },
      select: { memberCode: true },
    });
    if (member?.memberCode) {
      for (const mapping of mappings) mapping.memberCode = member.memberCode;
    }
  }

  // Open lifecycle jobs per mapping (duplicate / concurrent renew protection).
  const openJobsByMapping = new Map();
  if (db?.biometricLifecycleJob?.findMany && mappings.length) {
    const openRows = await db.biometricLifecycleJob.findMany({
      where: {
        memberBiometricId: { in: mappings.map((m) => m.id) },
        status: { in: ["PENDING", "RUNNING", "PENDING_DEVICE_OFFLINE"] },
      },
      select: { memberBiometricId: true, type: true, status: true, id: true },
    });
    for (const row of openRows) {
      if (!isOpenLifecycleJobBlocking(row)) continue;
      const list = openJobsByMapping.get(row.memberBiometricId) || [];
      list.push(row);
      openJobsByMapping.set(row.memberBiometricId, list);
    }
  }

  let cryptoKeyAvailable = false;
  try {
    cryptoKeyAvailable = Boolean(loadLifecycleEncryptionKey(env));
  } catch {
    cryptoKeyAvailable = false;
  }

  const enqueued = [];
  const skippedMappings = [];
  for (const mapping of mappings) {
    if (isStaffMapping(mapping)) continue;
    if (mapping.enrollmentStatus === "NOT_ENROLLED") continue;

    let backup = mapping.activeBackup;
    if (!isRestorableBackup(backup)) {
      backup = await db.memberBiometricTemplateBackup.findFirst({
        where: {
          memberBiometricId: mapping.id,
          status: { in: ["VERIFIED", "DELETED_ON_DEVICE"] },
        },
        orderBy: { createdAt: "desc" },
      });
    }

    const eligibility = evaluateRenewRestoreMappingEligibility({
      mapping,
      backup,
      device: mapping.device,
      applyHold: applyHoldIds.has(String(mapping.id)),
      hasOpenLifecycleJob: (openJobsByMapping.get(mapping.id) || []).length > 0,
      cryptoKeyAvailable,
      env,
    });

    if (!eligibility.eligible) {
      skippedMappings.push({
        mappingId: mapping.id,
        reason: eligibility.reason,
        needsRestore: eligibility.needsRestore,
      });
      if (
        eligibility.reason === RENEW_RESTORE_BLOCK.APPLY_HOLD ||
        eligibility.reason === RENEW_RESTORE_BLOCK.BACKUP_IDENTITY_MISMATCH ||
        eligibility.reason === RENEW_RESTORE_BLOCK.BACKUP_INVALID ||
        eligibility.reason === RENEW_RESTORE_BLOCK.NO_BACKUP
      ) {
        await writeLifecycleAudit(db, {
          memberBiometricId: mapping.id,
          deviceId: mapping.deviceId,
          deviceUserId: mapping.deviceUserId,
          backupId: backup?.id ?? null,
          operation: "SKIP",
          success: false,
          applied: false,
          dryRun: true,
          detail: eligibility.reason,
          errorMessage: eligibility.reason,
        });
      }
      continue;
    }

    const admsReenroll = Boolean(eligibility.admsReenroll);

    // Fail closed: backup must match mapping + device + PIN serial identity.
    // ADMS re-enroll without backup skips this gate (no template row yet).
    if (
      !admsReenroll &&
      !backupIdentityMatches({ backup, device: mapping.device, mapping })
    ) {
      await writeLifecycleAudit(db, {
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: mapping.deviceUserId,
        backupId: backup?.id ?? null,
        operation: "SKIP",
        success: false,
        applied: false,
        dryRun: true,
        detail: "BACKUP_IDENTITY_MISMATCH",
        errorMessage: "BACKUP_IDENTITY_MISMATCH",
      });
      continue;
    }

    // Restrict restore fingers to allowlisted indexes for this exact mapping.
    const backupFingers = admsReenroll
      ? [0]
      : fingerIndexesFromBackup(backup);
    const allowedSet = new Set(
      allowlistedFingerIndexes(allowlist, {
        mappingId: mapping.id,
        memberId: mapping.memberId,
        deviceId: mapping.deviceId,
        deviceUserId: mapping.deviceUserId,
        memberCode: mapping.memberCode,
      }).map(Number)
    );
    const allowedFingers = admsReenroll
      ? backupFingers
      : backupFingers.filter((f) => allowedSet.has(Number(f)));
    if (!allowedFingers.length) {
      await writeLifecycleAudit(db, {
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: mapping.deviceUserId,
        backupId: backup?.id ?? null,
        operation: "SKIP",
        success: false,
        applied: false,
        dryRun: true,
        detail: "NO_ALLOWLISTED_FINGER_INDEX",
        errorMessage: "NO_ALLOWLISTED_FINGER_INDEX",
      });
      continue;
    }

    const idempotencyKey = renewIdempotencyKey(mapping.id, membership.id, mode);
    // Idempotency BEFORE hold mutation — a late/duplicate enqueue must never
    // re-DISABLE auth after a successful verified restore (AUTH_ENABLE).
    if (db?.biometricLifecycleJob?.findUnique) {
      const existing = await db.biometricLifecycleJob.findUnique({
        where: { idempotencyKey },
      });
      if (existing) {
        // Heal orphaned success: restore verified but a late enqueue previously
        // re-applied the hold after AUTH_ENABLE.
        if (
          String(existing.status) === "SUCCEEDED" &&
          (existing.resultJson?.authEnabled === true ||
            existing.resultJson?.applied === true) &&
          (mapping.authorizationStatus !== "ENABLED" ||
            mapping.restoreRequiredUntilVerified === true)
        ) {
          await db.memberBiometric.update({
            where: { id: mapping.id },
            data: {
              authorizationStatus: "ENABLED",
              restoreRequiredUntilVerified: false,
              deviceTemplateState: "ON_DEVICE",
              status: "ACTIVE",
            },
          });
          mapping.authorizationStatus = "ENABLED";
          mapping.restoreRequiredUntilVerified = false;
          mapping.deviceTemplateState = "ON_DEVICE";
      await writeLifecycleAudit(db, {
            memberBiometricId: mapping.id,
            deviceId: mapping.deviceId,
            deviceUserId: mapping.deviceUserId,
            backupId: backup?.id ?? null,
            jobId: existing.id,
            operation: "AUTH_ENABLE",
            success: true,
            applied: false,
            dryRun: true,
            detail: "RECONCILE_ORPHANED_RESTORE_SUCCESS",
          });
        }
        skippedMappings.push({
          mappingId: mapping.id,
          reason: "IDEMPOTENT_EXISTS",
          needsRestore: String(existing.status) !== "SUCCEEDED",
          existingJobId: existing.id,
          existingStatus: existing.status,
        });
        continue;
      }
    }

    // Durable restore-required hold (independent of physical deviceTemplateState).
    // Do NOT set deviceTemplateState=REMOVED merely because a restore was queued.
    // Only apply when we are about to create a new job.
    const needsHoldUpdate =
      mapping.authorizationStatus !== "DISABLED" ||
      mapping.restoreRequiredUntilVerified !== true;
    if (needsHoldUpdate) {
      await db.memberBiometric.update({
        where: { id: mapping.id },
        data: {
          authorizationStatus: "DISABLED",
          restoreRequiredUntilVerified: true,
        },
      });
      mapping.authorizationStatus = "DISABLED";
      mapping.restoreRequiredUntilVerified = true;
      await writeLifecycleAudit(db, {
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: mapping.deviceUserId,
        backupId: backup?.id ?? null,
        operation: "AUTH_DISABLE",
        success: true,
        applied: false,
        dryRun: true,
        detail: "pre_renew_restore_queue_restore_required",
      });
    }

    const job = await createJobIdempotent(db, {
      type: "RENEW_RESTORE",
      status: "PENDING",
      memberId,
      memberBiometricId: mapping.id,
      backupId: backup?.id ?? null,
      deviceId: mapping.deviceId,
      idempotencyKey,
      nextAttemptAt: new Date(),
      resultJson: {
        mode,
        dryRun: mode === "dry",
        fingerIndexes: allowedFingers,
        preservePin: String(mapping.deviceUserId),
        allowlistPin: String(mapping.deviceUserId),
        renewedMembershipId: membership.id,
        admsReenroll,
      },
    });
    if (job) enqueued.push(job);
  }

  return {
    skipped: enqueued.length === 0,
    reason: enqueued.length === 0 ? "NO_ELIGIBLE_MAPPINGS" : null,
    enqueued,
    skippedMappings,
    usedLifecycle: enqueued.length > 0,
    fullyPaid,
    valid,
    mode,
  };
}

export function lifecycleApplyMode(env = process.env) {
  return {
    enabled: isBiometricLifecycleEnabled(env),
    apply: isBiometricLifecycleApplyEnabled(env),
  };
}

export {
  membershipFullyPaid,
  membershipValidNow,
};
