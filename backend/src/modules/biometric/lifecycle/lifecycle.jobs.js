import { REQUIRED_STAGING_DB, parseDbName } from "../../../config/env-profile.js";
import { writeLifecycleAudit } from "./lifecycle.audit.js";
import {
  decryptAndVerifyBackupFingers,
  loadLifecycleEncryptionKey,
} from "./lifecycle.crypto.js";
import { createLifecycleDevicePort } from "./lifecycle.device-port.js";
import {
  isBiometricLifecycleApplyEnabled,
  isBiometricLifecycleEnabled,
  isStrictLifecycleDryRun,
} from "./lifecycle.gates.js";
import {
  assertStrictDryRunNoWrite,
  createWriteBlockingDbProxy,
} from "./lifecycle.strict-dry-run.js";
import {
  allowlistedFingerIndexes,
  resolveLifecycleHwAllowlist,
} from "./lifecycle.hardware-allowlist.js";
import {
  backoffMs,
  finalizeRestoreAuthorization,
  isVerifiedBackup,
  jobAllowsHardware,
  lifecycleModeFromJob,
  planExpireDelete,
  planRenewRestore,
  reconcileExpireProbe,
  reconcileRestoreProbe,
  verifyReadbackAgainstBackup,
} from "./lifecycle.orchestration.js";
import { selectCurrentMembership } from "../../membership/membership-latest.helper.js";
import {
  isLifecyclePilotOnlyMode,
  isMemberCodeInLifecycleScope,
} from "./lifecycle.pilot.js";

async function assertStagingDatabaseForLifecycle(db, env = process.env) {
  if (String(env.GYM_ENV_PROFILE || "") !== "staging") return;
  const configured = parseDbName(env.DATABASE_URL || "");
  if (configured !== REQUIRED_STAGING_DB) {
    throw new Error(
      `Lifecycle refused: staging DATABASE_URL resolves to "${configured}", expected "${REQUIRED_STAGING_DB}"`
    );
  }
  if (typeof db?.$queryRaw === "function") {
    const rows = await db.$queryRaw`SELECT DATABASE() AS d`;
    const connected = String(rows?.[0]?.d || rows?.[0]?.D || "");
    if (connected && connected !== REQUIRED_STAGING_DB) {
      throw new Error(
        `Lifecycle refused: connected database is "${connected}", expected "${REQUIRED_STAGING_DB}"`
      );
    }
  }
}

const CLAIMABLE = ["PENDING", "PENDING_DEVICE_OFFLINE", "RUNNING"];
const STALE_LOCK_MS = 5 * 60 * 1000;

function nowOr(now) {
  return now instanceof Date ? now : new Date();
}

function expectedFingersFromPlain(plainFingers) {
  return (plainFingers || []).map((f) => ({
    fingerIndex: Number(f.fingerIndex),
    plaintextSha256: f.plaintextSha256,
  }));
}

function expectedFingersFromBackup(backup) {
  return (backup?.encryptedFingers || []).map((f) => ({
    fingerIndex: Number(f.fingerIndex),
    plaintextSha256: f.plaintextSha256,
  }));
}

/** Prefer real person name on device; memberCode only as last resort. */
function resolveDeviceDisplayName(mapping) {
  const fromFull = String(mapping?.fullName || mapping?.member?.fullName || "")
    .replace(/[\r\n\t]/g, " ")
    .trim();
  if (fromFull) return fromFull;
  const code = String(mapping?.memberCode || mapping?.member?.memberCode || "")
    .replace(/[\r\n\t]/g, " ")
    .trim();
  return code || null;
}

/** Identity + backup context for allowlisted COM device port. */
function hardwarePortArgs({ mapping, device, backup, fingerIndexes, fingers }) {
  const displayName = resolveDeviceDisplayName(mapping);
  return {
    deviceUserId: mapping?.deviceUserId,
    fingerIndexes,
    fingers,
    userName: displayName,
    connectionMode: device?.connectionMode || "TCP",
    device: device
      ? {
          id: device.id,
          ipAddress: device.ipAddress,
          serialNumber: device.serialNumber,
          port: device.port,
          connectionMode: device.connectionMode || "TCP",
          lastSeenAt: device.lastSeenAt || null,
        }
      : null,
    mapping: mapping
      ? {
          id: mapping.id,
          memberId: mapping.memberId,
          deviceUserId: mapping.deviceUserId,
          memberCode: mapping.memberCode || null,
          fullName: displayName,
          deviceTemplateState: mapping.deviceTemplateState || null,
        }
      : null,
    backup: backup
      ? {
          id: backup.id,
          status: backup.status,
          envelopeChecksum: backup.envelopeChecksum,
          verifiedAt: backup.verifiedAt,
          deviceUserId: backup.deviceUserId,
          memberBiometricId: backup.memberBiometricId,
        }
      : null,
  };
}

async function loadJobContext(db, job) {
  const [mapping, backup, device, memberships] = await Promise.all([
    db.memberBiometric.findUnique({ where: { id: job.memberBiometricId } }),
    job.backupId
      ? db.memberBiometricTemplateBackup.findUnique({ where: { id: job.backupId } })
      : Promise.resolve(null),
    db.biometricDevice.findUnique({ where: { id: job.deviceId } }),
    db.membership.findMany({
      where: { memberId: job.memberId },
      include: { payments: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  // Always refresh memberCode + fullName for allowlist and device Name display.
  // Do not trust empty mapping.fullName — that previously wrote Name=MEM-xxxxx on restore.
  if (mapping && db?.member?.findUnique) {
    const member = await db.member.findUnique({
      where: { id: mapping.memberId },
      select: { memberCode: true, fullName: true },
    });
    if (member?.memberCode) mapping.memberCode = member.memberCode;
    const display = String(member?.fullName || "")
      .replace(/[\r\n\t]/g, " ")
      .trim();
    if (display) mapping.fullName = display;
  }
  return { mapping, backup, device, memberships };
}

async function finishJob(db, jobId, patch) {
  return db.biometricLifecycleJob.update({
    where: { id: jobId },
    data: {
      ...patch,
      lockedAt: null,
      completedAt:
        patch.status &&
        ["SUCCEEDED", "FAILED", "SKIPPED_NO_BACKUP", "SKIPPED_NOT_ELIGIBLE"].includes(
          patch.status
        )
          ? new Date()
          : patch.completedAt,
    },
  });
}

async function scheduleRetry(db, job, errorMessage, status = "PENDING") {
  const attempts = (job.attempts || 0) + 1;
  if (attempts >= (job.maxAttempts || 8)) {
    return finishJob(db, job.id, {
      status: "FAILED",
      attempts,
      lastError: errorMessage,
      resultJson: { ...(job.resultJson || {}), terminal: true },
    });
  }
  return finishJob(db, job.id, {
    status,
    attempts,
    lastError: errorMessage,
    nextAttemptAt: new Date(Date.now() + backoffMs(attempts)),
  });
}

async function disableAuth(db, mapping, { jobId, backupId, detail }, env = process.env) {
  if (!mapping) return;
  if (isStrictLifecycleDryRun(env)) {
    assertStrictDryRunNoWrite(env, "disableAuth");
  }
  if (mapping.authorizationStatus !== "DISABLED") {
    await db.memberBiometric.update({
      where: { id: mapping.id },
      data: { authorizationStatus: "DISABLED" },
    });
  } else {
    // Ensure in-memory view stays consistent for callers
    mapping.authorizationStatus = "DISABLED";
  }
  await writeLifecycleAudit(
    db,
    {
      jobId,
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: mapping.deviceUserId,
      backupId: backupId ?? null,
      operation: "AUTH_DISABLE",
      success: true,
      applied: false,
      dryRun: true,
      detail: detail ?? null,
    },
    env
  );
}

async function enableAuth(db, mapping, { jobId, backupId, detail }, env = process.env) {
  if (isStrictLifecycleDryRun(env)) {
    assertStrictDryRunNoWrite(env, "enableAuth");
  }
  await db.memberBiometric.update({
    where: { id: mapping.id },
    data: {
      authorizationStatus: "ENABLED",
      status: "ACTIVE",
      deviceTemplateState: "ON_DEVICE",
      restoreRequiredUntilVerified: false,
    },
  });
  mapping.authorizationStatus = "ENABLED";
  mapping.deviceTemplateState = "ON_DEVICE";
  mapping.restoreRequiredUntilVerified = false;
  await writeLifecycleAudit(
    db,
    {
      jobId,
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: mapping.deviceUserId,
      backupId: backupId ?? null,
      operation: "AUTH_ENABLE",
      success: true,
      applied: false,
      dryRun: true,
      detail: detail ?? null,
    },
    env
  );
}

async function markDeletedOnDevice(db, { backup, mapping }, env = process.env) {
  if (isStrictLifecycleDryRun(env)) {
    assertStrictDryRunNoWrite(env, "markDeletedOnDevice");
  }
  // Confirmed physical absence only. Sets durable restore hold so membership
  // sync cannot re-ENABLE until verified RENEW_RESTORE readback.
  // Preserves activeBackupId and encrypted backup row (status → DELETED_ON_DEVICE).
  if (backup?.id) {
    await db.memberBiometricTemplateBackup.update({
      where: { id: backup.id },
      data: { status: "DELETED_ON_DEVICE", deletedAt: new Date() },
    });
  }
  await db.memberBiometric.update({
    where: { id: mapping.id },
    data: {
      deviceTemplateState: "REMOVED",
      authorizationStatus: "DISABLED",
      restoreRequiredUntilVerified: true,
    },
  });
  mapping.deviceTemplateState = "REMOVED";
  mapping.authorizationStatus = "DISABLED";
  mapping.restoreRequiredUntilVerified = true;
}

/**
 * Claim due jobs (CAS on status). Recovers stale RUNNING locks after restart.
 * Strict dry-run: never claims (no job status updates).
 */
export async function claimDueLifecycleJobs(db, {
  limit = 10,
  now = new Date(),
  staleLockMs = STALE_LOCK_MS,
  env = process.env,
} = {}) {
  if (isStrictLifecycleDryRun(env)) {
    return [];
  }
  const due = await db.biometricLifecycleJob.findMany({
    where: {
      OR: [
        {
          status: { in: ["PENDING", "PENDING_DEVICE_OFFLINE"] },
          OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
        },
        {
          status: "RUNNING",
          lockedAt: { lte: new Date(now.getTime() - staleLockMs) },
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  const claimed = [];
  const claimedMappings = new Set();
  for (const job of due) {
    if (!CLAIMABLE.includes(job.status)) continue;
    // One owner per mapping: skip if another RUNNING job already owns it
    // (or already claimed in this batch).
    if (claimedMappings.has(job.memberBiometricId)) continue;
    const otherRunning = await db.biometricLifecycleJob.findMany({
      where: {
        memberBiometricId: job.memberBiometricId,
        status: "RUNNING",
      },
      take: 5,
    });
    // Allow reclaim of this job's own stale RUNNING row; block other RUNNING owners.
    const foreignRunning = otherRunning.filter((r) => r.id !== job.id);
    if (foreignRunning.length > 0) continue;

    const updated = await db.biometricLifecycleJob.updateMany({
      where: {
        id: job.id,
        status: job.status,
        attempts: job.attempts,
      },
      data: {
        status: "RUNNING",
        lockedAt: now,
      },
    });
    if (updated.count === 1) {
      claimed.push({ ...job, status: "RUNNING", lockedAt: now });
      claimedMappings.add(job.memberBiometricId);
    }
  }
  return claimed;
}

async function processExpireDelete(db, job, ctx, devicePort, env) {
  let { mapping, backup, device, memberships } = ctx;

  // ADMS: pull OPERLOG FP backup before delete so renew can restore the same finger.
  if (
    String(device?.connectionMode || "").toUpperCase() === "ADMS" &&
    !isVerifiedBackup(backup)
  ) {
    try {
      const { ensureAdmsFpBackupForMapping } = await import(
        "../adms/adms.ensure-fp-backup.js"
      );
      const pulled = await ensureAdmsFpBackupForMapping({
        device,
        mapping,
        env,
        timeoutMs: Number(env.ZK_ADMS_BACKUP_PULL_TIMEOUT_MS) || 90_000,
        forceCheck: true,
      });
      if (pulled.ok && pulled.backup) {
        backup = pulled.backup;
        ctx.backup = backup;
        if (db?.biometricLifecycleJob?.update && job?.id) {
          await db.biometricLifecycleJob.update({
            where: { id: job.id },
            data: { backupId: backup.id },
          });
          job.backupId = backup.id;
        }
        await writeLifecycleAudit(db, {
          jobId: job.id,
          memberBiometricId: mapping?.id,
          deviceId: mapping?.deviceId || job.deviceId,
          deviceUserId: mapping?.deviceUserId || "unknown",
          backupId: backup.id,
          operation: "BACKUP_VERIFY",
          success: true,
          applied: false,
          dryRun: true,
          detail: JSON.stringify({
            source: "ADMS_CHECK_BEFORE_EXPIRE",
            code: pulled.code,
          }),
        });
      } else {
        await writeLifecycleAudit(db, {
          jobId: job.id,
          memberBiometricId: mapping?.id,
          deviceId: mapping?.deviceId || job.deviceId,
          deviceUserId: mapping?.deviceUserId || "unknown",
          backupId: null,
          operation: "BACKUP_VERIFY",
          success: false,
          applied: false,
          dryRun: true,
          detail: "ADMS_BACKUP_PULL_BEFORE_EXPIRE_FAILED",
          errorMessage: pulled.error || pulled.code || "BACKUP_PULL_FAILED",
        });
        // Prefer retry over deleting the only copy of the template.
        await disableAuth(db, mapping, {
          jobId: job.id,
          backupId: null,
          detail: "WAITING_ADMS_FP_BACKUP_BEFORE_DELETE",
        });
        return scheduleRetry(
          db,
          job,
          pulled.error || pulled.code || "ADMS_BACKUP_PULL_BEFORE_EXPIRE_FAILED"
        );
      }
    } catch (error) {
      await disableAuth(db, mapping, {
        jobId: job.id,
        backupId: null,
        detail: "ADMS_BACKUP_PULL_ERROR",
      });
      return scheduleRetry(
        db,
        job,
        error instanceof Error ? error.message : "ADMS_BACKUP_PULL_ERROR"
      );
    }
  }

  const plan = planExpireDelete({ mapping, backup, device });

  if (plan.disableAuth) {
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup?.id,
      detail: plan.reason || "expire_delete",
    });
  }

  if (plan.action === "SKIP" || plan.action === "SKIP_NO_BACKUP" || plan.action === "FAIL") {
    await writeLifecycleAudit(db, {
      jobId: job.id,
      memberBiometricId: mapping?.id,
      deviceId: job.deviceId,
      deviceUserId: mapping?.deviceUserId || "unknown",
      backupId: backup?.id,
      operation: "SKIP",
      success: plan.action !== "FAIL",
      applied: false,
      dryRun: true,
      detail: plan.reason,
      errorMessage: plan.action === "FAIL" ? plan.reason : null,
    });
    return finishJob(db, job.id, {
      status: plan.nextJobStatus,
      attempts: (job.attempts || 0) + 1,
      lastError: plan.reason,
      resultJson: { dryRun: true, applied: false, plan },
    });
  }

  const mode = lifecycleModeFromJob(job);
  const apply = jobAllowsHardware(job, isBiometricLifecycleApplyEnabled(env));
  if (!apply) {
    await writeLifecycleAudit(db, {
      jobId: job.id,
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: mapping.deviceUserId,
      backupId: backup?.id,
      operation: "DEVICE_DELETE",
      success: true,
      applied: false,
      dryRun: true,
      detail: JSON.stringify({
        mode,
        wouldDeleteIndexes: plan.fingerIndexes,
        preserveMapping: true,
        preserveBackupRef: true,
        message:
          mode === "dry"
            ? "QUEUED_DRY_MODE_NO_HARDWARE"
            : "APPLY_FALSE_DRY_RUN",
      }),
    });
    return finishJob(db, job.id, {
      status: "SUCCEEDED",
      attempts: (job.attempts || 0) + 1,
      resultJson: {
        mode,
        dryRun: true,
        applied: false,
        wouldDelete: true,
        fingerIndexes: plan.fingerIndexes,
        authDisabled: true,
        mappingPreserved: true,
        backupPreserved: true,
      },
    });
  }

  // Phase 8M: never delete on hardware if membership was renewed to ACTIVE.
  const hasActiveMembership = (memberships || []).some(
    (m) => String(m?.status || "") === "ACTIVE"
  );
  if (hasActiveMembership) {
    await writeLifecycleAudit(db, {
      jobId: job.id,
      memberBiometricId: mapping?.id,
      deviceId: job.deviceId,
      deviceUserId: mapping?.deviceUserId || "unknown",
      backupId: backup?.id,
      operation: "SKIP",
      success: true,
      applied: false,
      dryRun: false,
      detail: "MEMBERSHIP_RENEWED_ACTIVE",
    });
    return finishJob(db, job.id, {
      status: "SKIPPED_NOT_ELIGIBLE",
      attempts: (job.attempts || 0) + 1,
      lastError: "MEMBERSHIP_RENEWED_ACTIVE",
      resultJson: {
        dryRun: false,
        applied: false,
        reason: "MEMBERSHIP_RENEWED_ACTIVE",
        mappingPreserved: true,
        backupPreserved: true,
      },
    });
  }

  // Phase 8M: decrypt + integrity verify BEFORE any destructive delete.
  // ADMS enroll-without-backup: skip decrypt; delete user/templates on device only.
  const allowUnbackedDelete = Boolean(plan.allowUnbackedDelete);
  if (!allowUnbackedDelete) {
    try {
      decryptAndVerifyBackupFingers(backup, loadLifecycleEncryptionKey(env));
    } catch (error) {
      await disableAuth(db, mapping, {
        jobId: job.id,
        backupId: backup?.id,
        detail: "BACKUP_DECRYPT_FAILED_BEFORE_DELETE",
      });
      await writeLifecycleAudit(db, {
        jobId: job.id,
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: mapping.deviceUserId,
        backupId: backup?.id,
        operation: "BACKUP_VERIFY",
        success: false,
        applied: false,
        dryRun: false,
        detail: "BACKUP_DECRYPT_FAILED_BEFORE_DELETE",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      return finishJob(db, job.id, {
        status: "FAILED",
        attempts: (job.attempts || 0) + 1,
        lastError: "BACKUP_DECRYPT_FAILED_BEFORE_DELETE",
        resultJson: {
          mode: "apply",
          dryRun: false,
          applied: false,
          deleted: false,
          authDisabled: true,
          mappingPreserved: true,
          backupPreserved: true,
          reason: "BACKUP_DECRYPT_FAILED_BEFORE_DELETE",
        },
      });
    }
  }

  // APPLY path — probe/reconcile before destructive delete (crash recovery).
  const probe = await devicePort.probeTemplates(
    hardwarePortArgs({
      mapping,
      device,
      backup,
      fingerIndexes: plan.fingerIndexes,
    })
  );
  await writeLifecycleAudit(db, {
    jobId: job.id,
    memberBiometricId: mapping.id,
    deviceId: mapping.deviceId,
    deviceUserId: mapping.deviceUserId,
    backupId: backup?.id ?? null,
    operation: "PROBE",
    success: Boolean(probe.ok),
    applied: false,
    dryRun: Boolean(probe.dryRun),
    detail: JSON.stringify({
      presentIndexes: probe.presentIndexes || [],
      deviceOnline: probe.deviceOnline,
      message: probe.message || probe.error || null,
    }),
    errorMessage: probe.error || null,
  });

  if (probe.deviceOnline === false || probe.ok === false) {
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup?.id ?? null,
      detail: "DEVICE_OFFLINE_BEFORE_DELETE",
    });
    return scheduleRetry(db, job, probe.error || "DEVICE_OFFLINE", "PENDING_DEVICE_OFFLINE");
  }

  const recon = reconcileExpireProbe({
    expectedIndexes: plan.fingerIndexes,
    presentIndexes: probe.presentIndexes,
    probeOk: probe.ok === true,
  });

  if (recon.action === "UNCERTAIN") {
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup?.id ?? null,
      detail: recon.reason || "PROBE_UNCERTAIN",
    });
    return scheduleRetry(db, job, recon.reason || "PROBE_UNCERTAIN");
  }

  if (recon.action === "ALREADY_DELETED") {
    await markDeletedOnDevice(db, { backup, mapping }, env);
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup?.id ?? null,
      detail: "RECONCILE_ALREADY_DELETED",
    });
    await writeLifecycleAudit(db, {
      jobId: job.id,
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: mapping.deviceUserId,
      backupId: backup?.id ?? null,
      operation: "DEVICE_DELETE",
      success: true,
      applied: false,
      dryRun: false,
      detail: JSON.stringify({ reconciled: true, reason: recon.reason }),
    });
    return finishJob(db, job.id, {
      status: "SUCCEEDED",
      attempts: (job.attempts || 0) + 1,
      resultJson: {
        mode: "apply",
        dryRun: false,
        applied: false,
        reconciled: true,
        reason: recon.reason,
        authDisabled: true,
      },
    });
  }

  const del = await devicePort.deleteFingers(
    {
      ...hardwarePortArgs({
        mapping,
        device,
        backup,
        fingerIndexes: recon.stillPresent || plan.fingerIndexes,
      }),
      jobId: job.id,
      allowUnbackedDelete,
      deleteEntireUser: Boolean(plan.deleteEntireUser),
      disableUserOnDevice: Boolean(plan.disableUserOnDevice),
    }
  );
  if (!del.ok || !del.applied) {
    await writeLifecycleAudit(db, {
      jobId: job.id,
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: mapping.deviceUserId,
      backupId: backup?.id ?? null,
      operation: "DEVICE_DELETE",
      success: false,
      applied: false,
      dryRun: Boolean(del.dryRun),
      errorMessage: del.error || del.message || "DELETE_FAILED",
    });
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup?.id ?? null,
      detail: "DELETE_FAILED",
    });
    return scheduleRetry(db, job, del.error || del.message || "DELETE_FAILED");
  }

  // ADMS: trust device DELETE_FP ACKs (all finger slots). Do NOT re-probe via
  // the in-memory presence cache — clearing the cache then probing always
  // looked like "confirmed absent" even when the K40 still had the template.
  const admsAckDelete =
    String(device?.connectionMode || "").toUpperCase() === "ADMS" &&
    (String(del.message || "").startsWith("ADMS_DELETE") ||
      del.message === "ADMS_DELETE_FP_OK");
  if (admsAckDelete) {
    await markDeletedOnDevice(db, { backup, mapping }, env);
    await writeLifecycleAudit(db, {
      jobId: job.id,
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: mapping.deviceUserId,
      backupId: backup?.id ?? null,
      operation: "DEVICE_DELETE",
      success: true,
      applied: true,
      dryRun: false,
      detail: JSON.stringify({
        deletedIndexes: del.deletedIndexes,
        confirmedAbsent: true,
        verify: "ADMS_CMD_ACK",
        batchId: del.batchId || null,
      }),
    });
    return finishJob(db, job.id, {
      status: "SUCCEEDED",
      attempts: (job.attempts || 0) + 1,
      resultJson: {
        mode: "apply",
        dryRun: false,
        applied: true,
        deletedIndexes: del.deletedIndexes,
        confirmedAbsent: true,
        verify: "ADMS_CMD_ACK",
      },
    });
  }

  // Confirm absence after delete (COM / non-ADMS — do not trust delete alone).
  // Fail-closed: probe.ok must be true; failed export with empty indexes
  // is uncertainty — never mark REMOVED / applied.
  const post = await devicePort.probeTemplates(
    hardwarePortArgs({
      mapping,
      device,
      backup,
      fingerIndexes: plan.fingerIndexes,
    })
  );
  await writeLifecycleAudit(db, {
    jobId: job.id,
    memberBiometricId: mapping.id,
    deviceId: mapping.deviceId,
    deviceUserId: mapping.deviceUserId,
    backupId: backup?.id ?? null,
    operation: "PROBE",
    success: post.ok === true,
    applied: false,
    dryRun: Boolean(post.dryRun),
    detail: JSON.stringify({
      phase: "post_delete",
      presentIndexes: post.presentIndexes || [],
      deviceOnline: post.deviceOnline,
      message: post.message || post.error || null,
    }),
    errorMessage: post.ok === true ? null : post.error || post.code || "POST_DELETE_PROBE_FAILED",
  });
  const postRecon = reconcileExpireProbe({
    expectedIndexes: plan.fingerIndexes,
    presentIndexes: post.presentIndexes,
    probeOk: post.ok === true,
  });
  if (post.ok !== true || postRecon.action !== "ALREADY_DELETED") {
    const reason =
      post.ok !== true
        ? post.error || post.code || "DELETE_VERIFY_PROBE_FAILED"
        : postRecon.reason === "PROBE_MALFORMED"
          ? "DELETE_VERIFY_MALFORMED"
          : "DELETE_NOT_CONFIRMED";
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup?.id ?? null,
      detail: reason,
    });
    const offline =
      post.deviceOnline === false || post.code === "DEVICE_OFFLINE";
    return scheduleRetry(
      db,
      job,
      reason,
      offline ? "PENDING_DEVICE_OFFLINE" : undefined
    );
  }

  await markDeletedOnDevice(db, { backup, mapping }, env);
  await writeLifecycleAudit(db, {
    jobId: job.id,
    memberBiometricId: mapping.id,
    deviceId: mapping.deviceId,
    deviceUserId: mapping.deviceUserId,
    backupId: backup?.id ?? null,
    operation: "DEVICE_DELETE",
    success: true,
    applied: true,
    dryRun: false,
    detail: JSON.stringify({ deletedIndexes: del.deletedIndexes, confirmedAbsent: true }),
  });
  return finishJob(db, job.id, {
    status: "SUCCEEDED",
    attempts: (job.attempts || 0) + 1,
    resultJson: {
      mode: "apply",
      dryRun: false,
      applied: true,
      deletedIndexes: del.deletedIndexes,
      confirmedAbsent: true,
    },
  });
}

async function processRenewRestore(db, job, ctx, devicePort, env, at) {
  const { mapping, backup, device, memberships } = ctx;
  const selected = selectCurrentMembership(memberships, {
    now: nowOr(at),
    requireFullyPaid: true,
  });
  const chosen = selected.membership || memberships[0] || null;
  const fullyPaid = Boolean(selected.fullyPaid);
  const valid = Boolean(selected.validNow) && selected.denialReason == null;

  // ADMS without COM backup: renew = remote ENROLL_FP (member places finger again).
  const admsReenrollPlan = planRenewRestore({
    mapping,
    backup,
    device,
    membershipFullyPaid: fullyPaid,
    membershipValid: valid,
    deviceOnline: true,
    checksumValid: Boolean(backup),
  });
  if (admsReenrollPlan.action === "RE_ENROLL") {
    const applyReenroll = jobAllowsHardware(
      job,
      isBiometricLifecycleApplyEnabled(env)
    );
    if (!applyReenroll) {
      await writeLifecycleAudit(db, {
        jobId: job.id,
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: mapping.deviceUserId,
        backupId: backup?.id,
        operation: "DEVICE_RESTORE",
        success: true,
        applied: false,
        dryRun: true,
        detail: JSON.stringify({ mode: "ADMS_REENROLL_DRY" }),
      });
      return finishJob(db, job.id, {
        status: "SUCCEEDED",
        attempts: (job.attempts || 0) + 1,
        resultJson: {
          mode: lifecycleModeFromJob(job),
          dryRun: true,
          wouldReenroll: true,
          authEnabled: false,
        },
      });
    }
  }
  if (admsReenrollPlan.action === "RE_ENROLL") {
    const member =
      (await db.member.findUnique({
        where: { id: mapping.memberId },
        select: { id: true, fullName: true, memberCode: true },
      })) || { memberCode: mapping.memberCode, fullName: mapping.memberCode };
    const freshDevice = await db.biometricDevice.findUnique({
      where: { id: device.id },
    });
    try {
      const { enrollFingerprintViaAdms } = await import(
        "../enrollment/enrollment.adms.js"
      );
      const enrolled = await enrollFingerprintViaAdms({
        device: freshDevice || device,
        member,
        deviceUserId: String(mapping.deviceUserId),
        fingerIndex: 0,
        env,
      });
      if (!enrolled?.ok) {
        throw new Error(enrolled?.error || "ADMS_REENROLL_FAILED");
      }
      await db.memberBiometric.update({
        where: { id: mapping.id },
        data: {
          deviceTemplateState: "ON_DEVICE",
          authorizationStatus: "ENABLED",
          restoreRequiredUntilVerified: false,
          enrollmentStatus: "ENROLLED",
          status: "ACTIVE",
        },
      });
      await writeLifecycleAudit(db, {
        jobId: job.id,
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: mapping.deviceUserId,
        backupId: backup?.id,
        operation: "DEVICE_RESTORE",
        success: true,
        applied: true,
        dryRun: false,
        detail: JSON.stringify({
          mode: "ADMS_REENROLL",
          batchId: enrolled.batchId || null,
        }),
      });
      return finishJob(db, job.id, {
        status: "SUCCEEDED",
        attempts: (job.attempts || 0) + 1,
        resultJson: {
          mode: "apply",
          applied: true,
          admsReenroll: true,
          authEnabled: true,
        },
      });
    } catch (error) {
      await disableAuth(db, mapping, {
        jobId: job.id,
        backupId: backup?.id,
        detail: "ADMS_REENROLL_FAILED",
      });
      return scheduleRetry(
        db,
        job,
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  let checksumValid = true;
  let plainFingers = null;
  if (isVerifiedBackup(backup) || backup?.status === "DELETED_ON_DEVICE") {
    try {
      plainFingers = decryptAndVerifyBackupFingers(
        backup,
        loadLifecycleEncryptionKey(env)
      );
    } catch {
      checksumValid = false;
    }
  } else {
    checksumValid = false;
  }

  // Scope probe/verify to allowlisted finger indexes only (e.g. Finger 5 of a 5+6 backup).
  const allowlistEarly = resolveLifecycleHwAllowlist(env);
  const allowedFingerSetEarly = new Set(
    allowlistedFingerIndexes(allowlistEarly, {
      mappingId: mapping.id,
      memberId: mapping.memberId,
      deviceId: mapping.deviceId,
      deviceUserId: mapping.deviceUserId,
      memberCode: mapping.memberCode,
    }).map(Number)
  );
  let expectedFingers = plainFingers
    ? expectedFingersFromPlain(plainFingers)
    : expectedFingersFromBackup(backup);
  if (allowedFingerSetEarly.size > 0) {
    expectedFingers = expectedFingers.filter((f) =>
      allowedFingerSetEarly.has(Number(f.fingerIndex))
    );
  }

  const probe = await devicePort.probeTemplates(
    hardwarePortArgs({
      mapping,
      device,
      backup,
      fingerIndexes: expectedFingers.map((f) => f.fingerIndex),
    })
  );
  // Device reachability is independent of template presence. An online device
  // with zero templates (pre-restore) must not be treated as offline.
  const deviceOnline =
    probe.deviceOnline !== false &&
    probe.code !== "DEVICE_OFFLINE" &&
    probe.code !== "HW_DEVICE_OFFLINE_OR_TIMEOUT";

  await writeLifecycleAudit(db, {
    jobId: job.id,
    memberBiometricId: mapping?.id,
    deviceId: job.deviceId,
    deviceUserId: mapping?.deviceUserId || "unknown",
    backupId: backup?.id,
    operation: "PROBE",
    success: Boolean(probe.ok),
    applied: false,
    dryRun: Boolean(probe.dryRun),
    detail: JSON.stringify({
      presentIndexes: probe.presentIndexes || [],
      readbackCount: Array.isArray(probe.readback) ? probe.readback.length : 0,
      deviceOnline,
    }),
    errorMessage: probe.error || null,
  });

  // Independent probe reconciliation (never trust job status alone).
  let alreadyOnDeviceVerified = false;
  let probeRecon = null;
  if (checksumValid && deviceOnline && expectedFingers.length) {
    probeRecon = reconcileRestoreProbe({
      expectedFingers,
      readback: probe.readback,
    });
    if (probeRecon.action === "ALREADY_RESTORED") {
      alreadyOnDeviceVerified = true;
    } else if (probeRecon.action === "FAIL") {
      // Uncertain / mismatched templates on device — do not enable, do not overwrite blindly.
      await disableAuth(db, mapping, {
        jobId: job.id,
        backupId: backup?.id,
        detail: probeRecon.reason,
      });
      await writeLifecycleAudit(db, {
        jobId: job.id,
        memberBiometricId: mapping?.id,
        deviceId: job.deviceId,
        deviceUserId: mapping?.deviceUserId || "unknown",
        backupId: backup?.id,
        operation: "PROBE",
        success: false,
        applied: false,
        dryRun: Boolean(probe.dryRun),
        detail: JSON.stringify({ reconciled: false, verification: probeRecon.verification }),
        errorMessage: probeRecon.reason,
      });
      return finishJob(db, job.id, {
        status: "FAILED",
        attempts: (job.attempts || 0) + 1,
        lastError: probeRecon.reason,
        resultJson: {
          dryRun: !isBiometricLifecycleApplyEnabled(env),
          applied: false,
          authEnabled: false,
          verification: probeRecon.verification,
        },
      });
    }
  }

  const plan = planRenewRestore({
    mapping,
    backup,
    device,
    membershipFullyPaid: fullyPaid,
    membershipValid: valid,
    deviceOnline,
    restoreVerified: false,
    alreadyOnDeviceVerified,
    checksumValid,
  });

  if (plan.action === "SKIP" || plan.action === "FAIL") {
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup?.id,
      detail: plan.reason,
    });
    await writeLifecycleAudit(db, {
      jobId: job.id,
      memberBiometricId: mapping?.id,
      deviceId: job.deviceId,
      deviceUserId: mapping?.deviceUserId || "unknown",
      backupId: backup?.id,
      operation: "SKIP",
      success: plan.action !== "FAIL",
      applied: false,
      dryRun: true,
      detail: plan.reason,
      errorMessage: plan.action === "FAIL" ? plan.reason : null,
    });
    return finishJob(db, job.id, {
      status: plan.nextJobStatus,
      attempts: (job.attempts || 0) + 1,
      lastError: plan.reason,
      resultJson: { dryRun: true, applied: false, plan },
    });
  }

  if (plan.action === "WAIT_DEVICE") {
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup?.id,
      detail: "DEVICE_OFFLINE",
    });
    return scheduleRetry(db, job, "DEVICE_OFFLINE", "PENDING_DEVICE_OFFLINE");
  }

  const mode = lifecycleModeFromJob(job);
  const apply = jobAllowsHardware(job, isBiometricLifecycleApplyEnabled(env));

  if (plan.action === "ENABLE") {
    // Require independent hash verification again before enable.
    const check = verifyReadbackAgainstBackup({
      expectedFingers,
      readback: probe.readback,
    });
    if (!check.ok || !plan.enableAuth) {
      await disableAuth(db, mapping, {
        jobId: job.id,
        backupId: backup?.id,
        detail: check.reason || "ENABLE_BLOCKED",
      });
      return finishJob(db, job.id, {
        status: "FAILED",
        attempts: (job.attempts || 0) + 1,
        lastError: check.reason || "ENABLE_WITHOUT_VERIFY_BLOCKED",
        resultJson: { verification: check },
      });
    }
    // Dry-run / APPLY-off jobs must never enable auth even if a live port
    // was injected and probe hashes already match on-device.
    if (!apply) {
      await disableAuth(db, mapping, {
        jobId: job.id,
        backupId: backup?.id,
        detail: "DRY_RUN_ENABLE_BLOCKED",
      });
      return finishJob(db, job.id, {
        status: "SUCCEEDED",
        attempts: (job.attempts || 0) + 1,
        resultJson: {
          mode,
          dryRun: true,
          applied: false,
          reconciled: true,
          alreadyOnDevice: true,
          authEnabled: false,
          wouldEnable: true,
          verification: check,
          reason: "JOB_DOES_NOT_ALLOW_HARDWARE",
        },
      });
    }
    if (backup?.id) {
      await db.memberBiometricTemplateBackup.update({
        where: { id: backup.id },
        data: { status: "RESTORED", restoredAt: new Date() },
      });
    }
    await enableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup.id,
      detail: "PROBE_CHECKSUMS_MATCH",
    });
    return finishJob(db, job.id, {
      status: "SUCCEEDED",
      attempts: (job.attempts || 0) + 1,
      resultJson: {
        applied: true,
        reconciled: true,
        alreadyOnDevice: true,
        authEnabled: true,
        verification: check,
      },
    });
  }

  if (!apply) {
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup.id,
      detail:
        mode === "dry" ? "QUEUED_DRY_MODE_NO_HARDWARE" : "APPLY_FALSE_RESTORE_DRY_RUN",
    });
    // Dry-run: keep hold; do NOT mutate physical deviceTemplateState.
    if (mapping.restoreRequiredUntilVerified !== true) {
      await db.memberBiometric.update({
        where: { id: mapping.id },
        data: {
          restoreRequiredUntilVerified: true,
          authorizationStatus: "DISABLED",
        },
      });
      mapping.restoreRequiredUntilVerified = true;
    }
    await writeLifecycleAudit(db, {
      jobId: job.id,
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: mapping.deviceUserId,
      backupId: backup.id,
      operation: "DEVICE_RESTORE",
      success: true,
      applied: false,
      dryRun: true,
      detail: JSON.stringify({
        mode,
        wouldRestoreIndexes: plan.fingerIndexes,
        preservePin: plan.preservePin,
        deviceTemplateStatePreserved: mapping.deviceTemplateState,
        message:
          mode === "dry"
            ? "QUEUED_DRY_MODE_AUTH_REMAINS_DISABLED"
            : "APPLY_FALSE_DRY_RUN_AUTH_REMAINS_DISABLED",
      }),
    });
    return finishJob(db, job.id, {
      status: "SUCCEEDED",
      attempts: (job.attempts || 0) + 1,
      resultJson: {
        mode,
        dryRun: true,
        applied: false,
        wouldRestore: true,
        fingerIndexes: plan.fingerIndexes,
        preservePin: String(mapping.deviceUserId),
        authEnabled: false,
        restoreRequiredUntilVerified: true,
        deviceTemplateState: mapping.deviceTemplateState,
        note: "Enable APPLY only after separate hardware approval",
      },
    });
  }

  // APPLY restore — never enable on verifyOk alone.
  // Restrict to allowlisted finger indexes for this exact mapping only.
  const allowedFingerSet = allowedFingerSetEarly;
  const restoreFingers = (plainFingers || []).filter((f) =>
    allowedFingerSet.has(Number(f.fingerIndex))
  );
  if (!restoreFingers.length) {
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup.id,
      detail: "NO_ALLOWLISTED_FINGER_INDEX",
    });
    return finishJob(db, job.id, {
      status: "FAILED",
      attempts: (job.attempts || 0) + 1,
      lastError: "NO_ALLOWLISTED_FINGER_INDEX",
      resultJson: { dryRun: false, applied: false, authEnabled: false },
    });
  }

  const restore = await devicePort.restoreTemplates(
    hardwarePortArgs({
      mapping,
      device,
      backup,
      fingers: restoreFingers,
      fingerIndexes: restoreFingers.map((f) => Number(f.fingerIndex)),
    })
  );

  const verification = verifyReadbackAgainstBackup({
    expectedFingers,
    readback: restore.readback,
  });
  const priorPhysicalState = mapping.deviceTemplateState ?? null;
  const fin = finalizeRestoreAuthorization({
    restoreOk: Boolean(restore.ok && restore.applied),
    verifyOk: verification.ok,
    previousDeviceTemplateState: priorPhysicalState,
    // Restore/readback/hash failure never implies confirmed absence.
    deviceAbsenceConfirmed: false,
  });

  await writeLifecycleAudit(db, {
    jobId: job.id,
    memberBiometricId: mapping.id,
    deviceId: mapping.deviceId,
    deviceUserId: mapping.deviceUserId,
    backupId: backup.id,
    operation: "DEVICE_RESTORE",
    success: fin.enableAuth,
    applied: Boolean(restore.applied),
    dryRun: Boolean(restore.dryRun),
    detail: JSON.stringify({
      message: restore.message || null,
      verification,
      ignoredPortVerifyOk: restore.verifyOk,
      preservePhysicalState: fin.preservePhysicalState,
      previousDeviceTemplateState: priorPhysicalState,
      decidedDeviceTemplateState: fin.deviceTemplateState,
      failureReason: fin.enableAuth
        ? null
        : verification.reason || restore.error || "RESTORE_OR_VERIFY_FAILED",
    }),
    errorMessage: restore.error || verification.reason || null,
  });

  if (!fin.enableAuth) {
    await disableAuth(db, mapping, {
      jobId: job.id,
      backupId: backup.id,
      detail: verification.reason || "RESTORE_OR_VERIFY_FAILED",
    });
    // Keep hold; never write false REMOVED — preserve last known physical state.
    const holdPatch = {
      authorizationStatus: "DISABLED",
      restoreRequiredUntilVerified: true,
    };
    if (!fin.preservePhysicalState && fin.deviceTemplateState === "REMOVED") {
      holdPatch.deviceTemplateState = "REMOVED";
    }
    await db.memberBiometric.update({
      where: { id: mapping.id },
      data: holdPatch,
    });
    mapping.restoreRequiredUntilVerified = true;
    mapping.authorizationStatus = "DISABLED";
    if (holdPatch.deviceTemplateState) {
      mapping.deviceTemplateState = holdPatch.deviceTemplateState;
    }
    return scheduleRetry(
      db,
      job,
      restore.error || verification.reason || "RESTORE_VERIFY_FAILED"
    );
  }

  await db.memberBiometricTemplateBackup.update({
    where: { id: backup.id },
    data: { status: "RESTORED", restoredAt: new Date() },
  });
  await enableAuth(db, mapping, {
    jobId: job.id,
    backupId: backup.id,
    detail: "RESTORE_VERIFIED_READBACK",
  });
  return finishJob(db, job.id, {
    status: "SUCCEEDED",
    attempts: (job.attempts || 0) + 1,
    resultJson: {
      mode: "apply",
      dryRun: false,
      applied: true,
      authEnabled: true,
      preservePin: String(mapping.deviceUserId),
      fingerIndexes: plan.fingerIndexes,
      verification,
    },
  });
}

/**
 * Strict dry-run: read-only plan for an existing job row. Never writes.
 */
async function simulateProcessLifecycleJob(db, job, env, at) {
  const guardedDb = createWriteBlockingDbProxy(db, env);
  const ctx = await loadJobContext(guardedDb, job);
  const { mapping, backup, device, memberships } = ctx;

  if (job.type === "EXPIRE_DELETE") {
    const plan = planExpireDelete({ mapping, backup, device });
    return {
      id: job.id,
      type: job.type,
      status: "STRICT_DRY_RUN",
      strictDryRun: true,
      resultJson: {
        dryRun: true,
        applied: false,
        strictDryRun: true,
        wouldMutateDb: false,
        wouldTouchHardware: false,
        plan,
      },
    };
  }

  if (job.type === "RENEW_RESTORE") {
    const membership = selectCurrentMembership(memberships || [], nowOr(at));
    const plan = planRenewRestore({
      mapping,
      backup,
      device,
      membershipFullyPaid: Boolean(membership),
      membershipValid: Boolean(membership),
      deviceOnline: true,
      restoreVerified: false,
      alreadyOnDeviceVerified: false,
      checksumValid: true,
    });
    return {
      id: job.id,
      type: job.type,
      status: "STRICT_DRY_RUN",
      strictDryRun: true,
      resultJson: {
        dryRun: true,
        applied: false,
        strictDryRun: true,
        wouldMutateDb: false,
        wouldTouchHardware: false,
        plan,
      },
    };
  }

  return {
    id: job.id,
    type: job.type,
    status: "STRICT_DRY_RUN",
    strictDryRun: true,
    resultJson: {
      dryRun: true,
      applied: false,
      strictDryRun: true,
      error: `UNKNOWN_JOB_TYPE:${job.type}`,
    },
  };
}

export async function processLifecycleJob(db, job, {
  devicePort = null,
  env = process.env,
  at = new Date(),
} = {}) {
  if (isStrictLifecycleDryRun(env)) {
    if (!isBiometricLifecycleEnabled(env)) {
      return {
        id: job.id,
        type: job.type,
        status: "SKIPPED_NOT_ELIGIBLE",
        strictDryRun: true,
        resultJson: { skipped: true, reason: "LIFECYCLE_DISABLED" },
      };
    }
    return simulateProcessLifecycleJob(db, job, env, at);
  }

  const port = devicePort || createLifecycleDevicePort(env);

  if (!isBiometricLifecycleEnabled(env)) {
    return finishJob(db, job.id, {
      status: "SKIPPED_NOT_ELIGIBLE",
      lastError: "LIFECYCLE_DISABLED",
      attempts: (job.attempts || 0) + 1,
      resultJson: { skipped: true },
    });
  }

  try {
    await assertStagingDatabaseForLifecycle(db, env);
  } catch (error) {
    return finishJob(db, job.id, {
      status: "FAILED",
      lastError: error instanceof Error ? error.message : "STAGING_DB_GATE",
      attempts: (job.attempts || 0) + 1,
      resultJson: { skipped: true, gate: "STAGING_DB" },
    });
  }

  const ctx = await loadJobContext(db, job);

  // Phase 8M: pilot-only mode must never process non-allowlisted members.
  if (isLifecyclePilotOnlyMode(env)) {
    const code = ctx.mapping?.memberCode || ctx.mapping?.member?.memberCode;
    if (!isMemberCodeInLifecycleScope(code, env)) {
      return finishJob(db, job.id, {
        status: "SKIPPED_NOT_ELIGIBLE",
        lastError: "PILOT_SCOPE_EXCLUDED",
        attempts: (job.attempts || 0) + 1,
        resultJson: {
          skipped: true,
          reason: "PILOT_SCOPE_EXCLUDED",
          applied: false,
          mappingPreserved: true,
          backupPreserved: true,
        },
      });
    }
  }

  if (job.type === "EXPIRE_DELETE") {
    return processExpireDelete(db, job, ctx, port, env);
  }
  if (job.type === "RENEW_RESTORE") {
    return processRenewRestore(db, job, ctx, port, env, nowOr(at));
  }
  return finishJob(db, job.id, {
    status: "FAILED",
    lastError: `UNKNOWN_JOB_TYPE:${job.type}`,
    attempts: (job.attempts || 0) + 1,
  });
}

export async function processDueLifecycleJobs(db, options = {}) {
  const env = options.env || process.env;
  if (isStrictLifecycleDryRun(env)) {
    return {
      claimed: 0,
      results: [],
      strictDryRun: true,
      skipped: true,
      reason: "STRICT_DRY_RUN_NO_CLAIM",
    };
  }
  const claimed = await claimDueLifecycleJobs(db, options);
  const results = [];
  for (const job of claimed) {
    results.push(await processLifecycleJob(db, job, options));
  }
  return { claimed: claimed.length, results };
}
