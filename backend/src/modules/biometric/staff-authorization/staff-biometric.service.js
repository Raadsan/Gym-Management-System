import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { prisma } from "../../../lib/prisma.js";
import { loadDatabaseDeviceUserIds } from "../enrollment/enrollment.blocked-ids.js";
import { allocateDeviceUserId } from "../enrollment/enrollment.ids.js";
import {
  claimEnrollmentSession,
  releaseEnrollmentSession,
} from "../enrollment/enrollment.lock.js";
import {
  enrollFingerprintViaAdms,
  shouldUseAdmsEnrollment,
} from "../enrollment/enrollment.adms.js";
import {
  enrollTimeoutSeconds,
  httpError,
  isSdkWorkerAvailable,
  runEnrollmentWorker,
  withSdkDevice,
  workerError,
} from "../enrollment/enrollment.runtime.js";

const sessions = new Map();

const registrationInclude = {
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      username: true,
      status: true,
      role: { select: { id: true, name: true, status: true } },
    },
  },
  device: {
    select: {
      id: true,
      name: true,
      serialNumber: true,
      deviceModel: true,
      ipAddress: true,
      port: true,
      connectionMode: true,
      connectionStatus: true,
      status: true,
      branchId: true,
      branch: { select: { id: true, branchName: true, branchCode: true } },
    },
  },
};

function assertBranch(access, branchId) {
  if (!access?.branchIds) return;
  if (!access.branchIds.includes(branchId)) {
    throw httpError("You cannot manage staff biometrics for this branch", 403);
  }
}

function branchFilter(access) {
  return access?.branchIds ? { in: access.branchIds } : undefined;
}

function publicSession(session) {
  return {
    sessionId: session.id,
    kind: "staff",
    userId: session.userId,
    deviceId: session.deviceId,
    state: session.state,
    message: session.message,
    deviceUserId: session.deviceUserId,
    fingerIndex: session.fingerIndex,
    enrolledAt: session.enrolledAt,
    error: session.error,
  };
}

function applyProgress(session, progress) {
  if (session.state === "cancelled" || session.state === "completed" || session.state === "failed") {
    return;
  }
  if (progress === "waiting_for_finger") {
    session.state = "waiting_for_finger";
    session.message = "Please place your thumb on the ZKTeco fingerprint scanner.";
    return;
  }
  if (progress === "processing") {
    session.state = "processing";
    session.message = "Checking the saved fingerprint";
    return;
  }
  session.state = "connecting";
  session.message = "Connecting to the fingerprint device";
}

export async function registrationStats(access) {
  const deviceWhere = {};
  if (branchFilter(access)) deviceWhere.branchId = branchFilter(access);
  const where = Object.keys(deviceWhere).length
    ? { device: deviceWhere }
    : {};
  const [total, active, inactive] = await Promise.all([
    prisma.userBiometric.count({ where }),
    prisma.userBiometric.count({ where: { ...where, status: "ACTIVE" } }),
    prisma.userBiometric.count({ where: { ...where, status: "INACTIVE" } }),
  ]);
  const registeredUsers = await prisma.userBiometric.groupBy({
    by: ["userId"],
    where,
  });
  return {
    total,
    active,
    inactive,
    registeredUsers: registeredUsers.length,
  };
}

export async function listRegistrations(query, access) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 10;
  const where = {};
  if (query.status) where.status = query.status;
  if (query.deviceId) where.deviceId = query.deviceId;
  if (branchFilter(access)) {
    where.device = { branchId: branchFilter(access) };
  }
  if (query.search?.trim()) {
    const q = query.search.trim();
    where.user = {
      OR: [
        { fullName: { contains: q } },
        { email: { contains: q } },
        { username: { contains: q } },
      ],
    };
  }

  const [total, rows] = await Promise.all([
    prisma.userBiometric.count({ where }),
    prisma.userBiometric.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { createdAt: "desc" },
      include: registrationInclude,
    }),
  ]);

  return {
    items: rows,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getRegistration(id, access) {
  const row = await prisma.userBiometric.findUnique({
    where: { id },
    include: registrationInclude,
  });
  if (!row) throw httpError("Staff biometric registration not found", 404);
  assertBranch(access, row.device.branchId);
  return row;
}

export async function listAvailableStaff(query, access) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  const where = { status: "ACTIVE" };
  if (query.search?.trim()) {
    const q = query.search.trim();
    where.OR = [
      { fullName: { contains: q } },
      { email: { contains: q } },
      { username: { contains: q } },
    ];
  }
  if (query.deviceId) {
    const device = await prisma.biometricDevice.findUnique({
      where: { id: query.deviceId },
      select: { id: true, branchId: true },
    });
    if (!device) throw httpError("Device not found", 404);
    assertBranch(access, device.branchId);
    where.biometrics = { none: { deviceId: device.id, status: "ACTIVE" } };
  }

  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        email: true,
        username: true,
        status: true,
        role: { select: { id: true, name: true, status: true } },
      },
    }),
  ]);

  return {
    items: rows,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function listAvailableDevices(query, access) {
  const where = {
    status: "ACTIVE",
    connectionMode: { in: ["TCP", "ADMS"] },
    ipAddress: { not: null },
  };
  if (query.branchId) {
    assertBranch(access, query.branchId);
    where.branchId = query.branchId;
  } else if (branchFilter(access)) {
    where.branchId = branchFilter(access);
  }

  return prisma.biometricDevice.findMany({
    where,
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      serialNumber: true,
      deviceModel: true,
      branchId: true,
      status: true,
      connectionMode: true,
      connectionStatus: true,
      ipAddress: true,
      port: true,
      branch: { select: { id: true, branchName: true } },
    },
  });
}

export function getEnrollmentSession(sessionId, access) {
  const session = sessions.get(sessionId);
  if (!session) throw httpError("Enrollment session not found", 404);
  if (session.branchId) assertBranch(access, session.branchId);
  return publicSession(session);
}

export function cancelEnrollment(sessionId, access) {
  const session = sessions.get(sessionId);
  if (!session) throw httpError("Enrollment session not found", 404);
  if (session.branchId) assertBranch(access, session.branchId);
  if (
    session.state === "completed" ||
    session.state === "failed" ||
    session.state === "cancelled"
  ) {
    return publicSession(session);
  }
  fs.writeFileSync(session.cancelFile, "cancel");
  session.state = "cancelled";
  session.message = "Enrollment cancelled";
  return publicSession(session);
}

export function startEnrollment(body, access) {
  const session = {
    id: randomUUID(),
    userId: body.userId,
    deviceId: body.deviceId,
    branchId: null,
    state: "connecting",
    message: "Connecting to the fingerprint device",
    deviceUserId: null,
    fingerIndex: 0,
    enrolledAt: null,
    error: null,
    cancelFile: path.join(os.tmpdir(), `gym-staff-enroll-${randomUUID()}.cancel`),
  };
  if (!claimEnrollmentSession(session.id)) {
    throw httpError(
      "Fingerprint enrollment is already running. Wait for the current member or staff enrollment to finish.",
      409
    );
  }
  sessions.set(session.id, session);
  void executeEnrollment(session, access).finally(() => {
    releaseEnrollmentSession(session.id);
    fs.rm(session.cancelFile, { force: true }, () => undefined);
  });
  return publicSession(session);
}

async function loadEligibleStaff(userId, deviceId, access) {
  const [user, device] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        username: true,
        status: true,
        role: { select: { id: true, name: true, status: true } },
      },
    }),
    prisma.biometricDevice.findUnique({ where: { id: deviceId } }),
  ]);

  if (!user) throw httpError("System user not found", 404);
  if (user.status !== "ACTIVE") throw httpError("Inactive system users cannot enroll a fingerprint", 400);
  if (!device) throw httpError("Device not found", 404);
  assertBranch(access, device.branchId);
  if (device.status !== "ACTIVE") throw httpError("Inactive devices cannot be used for enrollment", 400);
  if (device.connectionMode === "ADMS") {
    if (!String(device.serialNumber || "").trim()) {
      throw httpError("ADMS enrollment needs the device serial number", 400);
    }
  } else if (!device.ipAddress || !device.port) {
    throw httpError("Fingerprint enrollment needs a device LAN IP (COM)", 400);
  }
  if (device.connectionMode !== "TCP" && device.connectionMode !== "ADMS") {
    throw httpError("Unsupported device connection mode for enrollment", 400);
  }

  const existing = await prisma.userBiometric.findUnique({
    where: { userId_deviceId: { userId: user.id, deviceId: device.id } },
  });
  if (existing?.status === "ACTIVE") {
    throw httpError("This staff user already has an active fingerprint on the selected device", 409);
  }

  return { user, device, existing };
}

async function executeEnrollment(session, access) {
  try {
    const { user, device, existing } = await loadEligibleStaff(
      session.userId,
      session.deviceId,
      access
    );
    session.branchId = device.branchId;
    session.deviceId = device.id;

    const databaseIds = await loadDatabaseDeviceUserIds(device.id);
    const useAdms =
      shouldUseAdmsEnrollment(device, process.env) || !isSdkWorkerAvailable();

    let result;
    if (useAdms) {
      const freshDevice = await prisma.biometricDevice.findUnique({
        where: { id: device.id },
      });
      const deviceUserId = allocateDeviceUserId([], databaseIds);
      if (!deviceUserId) throw httpError("No free device user ID is available", 409);
      result = await enrollFingerprintViaAdms({
        device: freshDevice || device,
        person: {
          fullName: user.fullName,
          code: user.username || user.email,
          username: user.username,
        },
        deviceUserId,
        fingerIndex: 0,
        session,
        onProgress: (progress) => applyProgress(session, progress),
        backupKind: "staff",
        env: process.env,
      });
    } else {
      // When replacing an inactive mapping, free its previous ID for reallocation only if
      // we will assign a new one — keep it blocked so we do not collide mid-flight.
      result = await withSdkDevice(async () => {
        const listed = await runEnrollmentWorker(
          { action: "list", ip: device.ipAddress, port: device.port, timeoutSeconds: 20 },
          (progress) => applyProgress(session, progress),
          null
        );
        if (!listed.ok) throw workerError(listed);
        const deviceIds = String(listed.userIds ?? "")
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean);
        const deviceUserId = allocateDeviceUserId(deviceIds, databaseIds);
        if (!deviceUserId) throw httpError("No free device user ID is available", 409);

        session.state = "waiting_for_finger";
        session.message = "Please place your thumb on the ZKTeco fingerprint scanner.";
        const staffName =
          user.fullName.replace(/[\r\n\t]/g, " ").trim() ||
          user.username ||
          user.email ||
          "Staff";

        return runEnrollmentWorker(
          {
            action: "enroll",
            ip: device.ipAddress,
            port: device.port,
            userId: deviceUserId,
            name: staffName.slice(0, 24),
            fingerIndex: 0,
            timeoutSeconds: enrollTimeoutSeconds(),
          },
          (progress) => applyProgress(session, progress),
          session.cancelFile
        );
      });
    }

    if (!result.ok) throw workerError(result);
    if (!result.templateLength || result.templateLength <= 0) {
      throw httpError("The fingerprint template was not verified", 502);
    }

    const deviceUserId = String(result.deviceUserId);
    let saved;
    try {
      if (existing) {
        saved = await prisma.userBiometric.update({
          where: { id: existing.id },
          data: {
            deviceUserId,
            status: "ACTIVE",
            enrollmentStatus: "ENROLLED",
            authorizationStatus: "ENABLED",
            deviceTemplateState: "ON_DEVICE",
            restoreRequiredUntilVerified: false,
          },
        });
      } else {
        saved = await prisma.userBiometric.create({
          data: {
            userId: user.id,
            deviceId: device.id,
            deviceUserId,
            status: "ACTIVE",
            enrollmentStatus: "ENROLLED",
            authorizationStatus: "ENABLED",
            deviceTemplateState: "ON_DEVICE",
            restoreRequiredUntilVerified: false,
          },
        });
      }
    } catch (error) {
      const failed = httpError(
        `The fingerprint is on device user ${deviceUserId}, but it could not be linked to the staff user. No other device user was changed. Re-link or remove that device user carefully before retrying.`,
        500
      );
      failed.cause = error;
      throw failed;
    }

    {
      let backupResult;
      const admsMode = useAdms || result.mode === "ADMS";

      if (admsMode) {
        try {
          const { ensureAdmsFpBackupForMapping } = await import(
            "../adms/adms.ensure-fp-backup.js"
          );
          const pulled = await ensureAdmsFpBackupForMapping({
            device,
            mapping: saved,
            kind: "staff",
            env: process.env,
            timeoutMs: 90_000,
            forceCheck: true,
          });
          backupResult = {
            ok: Boolean(pulled.ok && pulled.backup?.id),
            backupId: pulled.backup?.id || null,
            reason: pulled.code || null,
          };
        } catch (backupError) {
          backupResult = {
            ok: false,
            reason:
              backupError instanceof Error
                ? backupError.message
                : "BACKUP_FAILED",
            backupId: null,
          };
        }
        // ADMS enroll already succeeded on device; inactive delete uses ADMS wipe
        // even without backup. Restore on Active needs OPERLOG backup — warn only.
        if (!backupResult?.ok && !backupResult?.backupId) {
          console.warn(
            "[staff-biometric] ADMS enroll ok but OPERLOG backup pending:",
            backupResult?.reason || "BACKUP_PULL_TIMEOUT"
          );
        }
      } else {
        const { captureStaffVerifiedBackup } = await import(
          "./staff-biometric.backup.js"
        );
        try {
          backupResult = await captureStaffVerifiedBackup(
            prisma,
            saved.id,
            process.env
          );
        } catch (backupError) {
          backupResult = {
            ok: false,
            reason:
              backupError instanceof Error
                ? backupError.message
                : "BACKUP_FAILED",
            backupId: null,
          };
        }

        const rollbackEnroll = async () => {
          try {
            await withSdkDevice(async () =>
              runEnrollmentWorker(
                {
                  action: "delete-user",
                  ip: device.ipAddress,
                  port: device.port,
                  userId: deviceUserId,
                  confirmDelete: true,
                  timeoutSeconds: 30,
                },
                () => {},
                null
              )
            );
          } catch {
            /* best effort */
          }
          try {
            await prisma.userBiometric.delete({ where: { id: saved.id } });
          } catch {
            /* best effort */
          }
        };

        if (backupResult?.reason === "DUPLICATE_FINGERPRINT_TEMPLATE") {
          await rollbackEnroll();
          throw httpError(
            `This fingerprint is already enrolled for ${backupResult.conflictMemberCode || "another person"}. Each person must use a different finger.`,
            409
          );
        }

        if (!backupResult?.ok && !backupResult?.backupId) {
          await rollbackEnroll();
          throw httpError(
            `Fingerprint capture succeeded but backup failed (${backupResult?.reason || "BACKUP_FAILED"}). Retry enrollment.`,
            502
          );
        }
      }
    }

    session.state = "completed";
    session.deviceUserId = saved.deviceUserId;
    session.enrolledAt = saved.createdAt;
    session.message = "Staff fingerprint enrolled successfully";
    session.error = null;
  } catch (error) {
    if (session.state !== "cancelled") session.state = "failed";
    session.error = error.message || "Staff fingerprint enrollment failed";
    session.message = session.error;
    console.error(
      "[staff-biometric] enrollment failed:",
      {
        userId: session.userId,
        deviceId: session.deviceId,
        error: session.error,
        statusCode: error?.statusCode ?? null,
      }
    );
  }
}

export async function deactivateRegistration(id, access) {
  const row = await getRegistration(id, access);
  if (row.status === "INACTIVE" && row.deviceTemplateState === "REMOVED") {
    return row;
  }
  const { deactivateStaffBiometrics } = await import("./staff-biometric.lifecycle.js");
  await deactivateStaffBiometrics(row.userId);
  return getRegistration(id, access);
}

export async function reactivateRegistration(id, access) {
  const row = await getRegistration(id, access);
  if (row.user.status !== "ACTIVE") {
    throw httpError("Cannot reactivate: the system user is inactive", 400);
  }
  if (row.device.status !== "ACTIVE") {
    throw httpError("Cannot reactivate: the biometric device is inactive", 400);
  }
  if (
    row.status === "ACTIVE" &&
    row.authorizationStatus === "ENABLED" &&
    row.deviceTemplateState === "ON_DEVICE" &&
    !row.restoreRequiredUntilVerified
  ) {
    return row;
  }

  const { reactivateStaffBiometrics } = await import("./staff-biometric.lifecycle.js");
  const results = await reactivateStaffBiometrics(row.userId);
  const failed = results.find((r) => !r.ok);
  if (failed?.needsEnroll) {
    throw httpError(
      "Cannot reactivate: no fingerprint backup. Start a new staff enrollment instead.",
      400
    );
  }
  if (failed) {
    throw httpError(
      `Fingerprint restore failed: ${failed.reason || "RESTORE_FAILED"}`,
      502
    );
  }
  return getRegistration(id, access);
}

export async function changeRegistrationStatus(id, status, access) {
  if (status === "INACTIVE") return deactivateRegistration(id, access);
  if (status === "ACTIVE") return reactivateRegistration(id, access);
  throw httpError("Unsupported status", 400);
}
