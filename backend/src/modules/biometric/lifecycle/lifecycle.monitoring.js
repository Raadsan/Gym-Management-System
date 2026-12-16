/**
 * Phase 8N.17 — lifecycle monitoring snapshot (read-only aggregation).
 * Never exposes keys, templates, or secrets.
 */

import { calendarDate } from "../attendance/attendance.helpers.js";
import {
  getLifecyclePilotMemberCodes,
  isLifecyclePilotOnlyMode,
} from "./lifecycle.pilot.js";
import {
  isBiometricLifecycleApplyEnabled,
  isBiometricLifecycleEnabled,
  isStrictLifecycleDryRun,
} from "./lifecycle.gates.js";
import { isBiometricLifecycleAutoBackupEnabled } from "./lifecycle.auto-backup.js";

/**
 * @param {import("@prisma/client").PrismaClient} db
 * @param {{ env?: NodeJS.ProcessEnv, at?: Date, jobLimit?: number }} [opts]
 */
export async function getLifecycleMonitoringSnapshot(
  db,
  { env = process.env, at = new Date(), jobLimit = 50 } = {}
) {
  const [
    jobsByStatusRows,
    openJobs,
    failedJobs,
    recentJobs,
    removedCount,
    missingBackupCount,
    devices,
    expireEligibleHint,
  ] = await Promise.all([
    db.biometricLifecycleJob.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    db.biometricLifecycleJob.findMany({
      where: { status: { in: ["PENDING", "RUNNING", "PENDING_DEVICE_OFFLINE"] } },
      orderBy: { createdAt: "desc" },
      take: jobLimit,
      select: {
        id: true,
        type: true,
        status: true,
        memberId: true,
        memberBiometricId: true,
        attempts: true,
        lastError: true,
        createdAt: true,
        nextAttemptAt: true,
      },
    }),
    db.biometricLifecycleJob.findMany({
      where: { status: "FAILED" },
      orderBy: { updatedAt: "desc" },
      take: jobLimit,
      select: {
        id: true,
        type: true,
        status: true,
        memberId: true,
        memberBiometricId: true,
        attempts: true,
        lastError: true,
        completedAt: true,
        updatedAt: true,
      },
    }),
    db.biometricLifecycleJob.findMany({
      orderBy: { createdAt: "desc" },
      take: jobLimit,
      select: {
        id: true,
        type: true,
        status: true,
        memberId: true,
        memberBiometricId: true,
        attempts: true,
        lastError: true,
        createdAt: true,
        completedAt: true,
      },
    }),
    db.memberBiometric.count({
      where: { deviceTemplateState: "REMOVED" },
    }),
    db.memberBiometric.count({
      where: {
        enrollmentStatus: "ENROLLED",
        activeBackupId: null,
        status: "ACTIVE",
      },
    }),
    db.biometricDevice.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        serialNumber: true,
        ipAddress: true,
        connectionStatus: true,
        lastSeenAt: true,
        lastSuccessfulSyncAt: true,
      },
    }),
    // Expired memberships with ON_DEVICE template and a backup — awaiting delete.
    db.memberBiometric.count({
      where: {
        deviceTemplateState: "ON_DEVICE",
        activeBackupId: { not: null },
        member: {
          memberships: {
            some: { status: "EXPIRED" },
            none: { status: "ACTIVE" },
          },
        },
      },
    }),
  ]);

  const jobsByStatus = Object.fromEntries(
    (jobsByStatusRows || []).map((r) => [r.status, r._count._all])
  );

  const pendingRestores = openJobs.filter((j) => j.type === "RENEW_RESTORE").length;
  const pendingDeletes = openJobs.filter((j) => j.type === "EXPIRE_DELETE").length;
  const uncertain = openJobs.filter((j) => j.status === "PENDING_DEVICE_OFFLINE").length;

  return {
    at: at.toISOString(),
    calendarDate: calendarDate(at),
    config: {
      lifecycleEnabledEffective: isBiometricLifecycleEnabled(env),
      lifecycleEnabledGlobal:
        String(env.ZK_BIOMETRIC_LIFECYCLE_ENABLED || "").toLowerCase() === "true",
      lifecycleApplyEffective: isBiometricLifecycleApplyEnabled(env),
      lifecycleApplyConfigured:
        String(env.ZK_BIOMETRIC_LIFECYCLE_APPLY || "").toLowerCase() === "true",
      pilotOnly: isLifecyclePilotOnlyMode(env),
      pilotCodes: getLifecyclePilotMemberCodes(env),
      autoBackup: isBiometricLifecycleAutoBackupEnabled(env),
      strictDryRun: isStrictLifecycleDryRun(env),
    },
    counts: {
      jobsByStatus,
      openJobs: openJobs.length,
      failedJobs: failedJobs.length,
      pendingDeletes,
      pendingRestores,
      uncertainDeviceOffline: uncertain,
      removedTemplates: removedCount,
      missingBackups: missingBackupCount,
      expiredAwaitingDelete: expireEligibleHint,
    },
    openJobs,
    failedJobs,
    recentJobs,
    devices: devices.map((d) => ({
      id: d.id,
      name: d.name,
      serialNumber: d.serialNumber,
      ipAddress: d.ipAddress,
      connectionStatus: d.connectionStatus,
      lastSeenAt: d.lastSeenAt,
      lastSuccessfulSyncAt: d.lastSuccessfulSyncAt,
    })),
  };
}

/**
 * List recent audits for a member biometric mapping.
 */
export async function getLifecycleHistoryForMapping(db, memberBiometricId, { limit = 50 } = {}) {
  const [jobs, audits] = await Promise.all([
    db.biometricLifecycleJob.findMany({
      where: { memberBiometricId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        type: true,
        status: true,
        attempts: true,
        lastError: true,
        resultJson: true,
        createdAt: true,
        completedAt: true,
      },
    }),
    db.biometricLifecycleAudit.findMany({
      where: { memberBiometricId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        jobId: true,
        operation: true,
        success: true,
        applied: true,
        dryRun: true,
        detail: true,
        errorMessage: true,
        createdAt: true,
      },
    }),
  ]);
  return { jobs, audits };
}

/**
 * Guarded requeue of a terminal FAILED job → PENDING (manual review recovery).
 * Does not enable APPLY. Does not clear restore holds.
 */
export async function requeueFailedLifecycleJob(db, jobId, { env = process.env } = {}) {
  if (!isBiometricLifecycleEnabled(env)) {
    const err = new Error("Lifecycle is not enabled (global or pilot)");
    err.code = "LIFECYCLE_DISABLED";
    err.statusCode = 503;
    throw err;
  }
  const job = await db.biometricLifecycleJob.findUnique({ where: { id: jobId } });
  if (!job) {
    const err = new Error("Job not found");
    err.code = "JOB_NOT_FOUND";
    err.statusCode = 404;
    throw err;
  }
  if (String(job.status) !== "FAILED") {
    const err = new Error(`Only FAILED jobs may be requeued (status=${job.status})`);
    err.code = "JOB_NOT_FAILED";
    err.statusCode = 409;
    throw err;
  }
  const updated = await db.biometricLifecycleJob.update({
    where: { id: jobId },
    data: {
      status: "PENDING",
      nextAttemptAt: new Date(),
      lockedAt: null,
      completedAt: null,
      lastError: null,
      // Keep attempts so maxAttempts still bounds total work; operator may need new job if exhausted.
      resultJson: {
        ...(job.resultJson && typeof job.resultJson === "object" ? job.resultJson : {}),
        requeuedAt: new Date().toISOString(),
        requeuedFrom: "FAILED",
      },
    },
  });
  return updated;
}
