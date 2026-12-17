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
import { captureTrainerVerifiedBackup } from "./trainer-biometric.backup.js";
import {
  assertTrainerCanEnroll,
  loadTrainerBiometrics,
  resolveTrainerBiometricStatus,
} from "./trainer-biometric.lifecycle.js";

const sessions = new Map();

const TRAINER_MENU_HINT = "/dashboard/trainers";

function assertBranch(access, branchId) {
  if (!access?.branchIds) return;
  if (!access.branchIds.includes(branchId)) {
    throw httpError("You cannot manage trainer biometrics for this branch", 403);
  }
}

function branchFilter(access) {
  return access?.branchIds ? { in: access.branchIds } : undefined;
}

function publicSession(session) {
  return {
    sessionId: session.id,
    kind: "trainer",
    trainerId: session.trainerId,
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
  if (
    session.state === "cancelled" ||
    session.state === "completed" ||
    session.state === "failed"
  ) {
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

export async function getTrainerEnrollmentStatus(trainerId, access) {
  const trainer = await prisma.trainer.findUnique({
    where: { id: trainerId },
    select: {
      id: true,
      trainerCode: true,
      fullName: true,
      status: true,
      branchId: true,
    },
  });
  if (!trainer) throw httpError("Trainer not found", 404);
  assertBranch(access, trainer.branchId);

  const biometrics = await loadTrainerBiometrics(trainerId);
  const resolved = resolveTrainerBiometricStatus(trainer, biometrics);
  return {
    trainerId: trainer.id,
    trainerCode: trainer.trainerCode,
    fullName: trainer.fullName,
    status: trainer.status,
    enrolled: resolved.enrollmentStatus === "ENROLLED",
    ...resolved,
    device: biometrics[0]?.device ?? null,
    mappings: biometrics,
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
  } else if (query.trainerId) {
    const trainer = await prisma.trainer.findUnique({
      where: { id: query.trainerId },
      select: { branchId: true },
    });
    if (!trainer) throw httpError("Trainer not found", 404);
    assertBranch(access, trainer.branchId);
    where.branchId = trainer.branchId;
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

export function startEnrollment(body, access) {
  const session = {
    id: randomUUID(),
    trainerId: body.trainerId,
    deviceId: body.deviceId || null,
    branchId: null,
    state: "connecting",
    message: "Connecting to the fingerprint device",
    deviceUserId: null,
    fingerIndex: 0,
    enrolledAt: null,
    error: null,
    cancelFile: path.join(
      os.tmpdir(),
      `gym-trainer-enroll-${randomUUID()}.cancel`
    ),
  };
  if (!claimEnrollmentSession(session.id)) {
    throw httpError(
      "Fingerprint enrollment is already running. Wait for the current enrollment to finish.",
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

async function resolveDeviceForTrainer(trainer, preferredDeviceId, access) {
  if (preferredDeviceId) {
    const device = await prisma.biometricDevice.findUnique({
      where: { id: preferredDeviceId },
    });
    if (!device) throw httpError("Device not found", 404);
    assertBranch(access, device.branchId);
    if (device.branchId !== trainer.branchId) {
      throw httpError("Device must be in the trainer's branch", 400);
    }
    if (device.status !== "ACTIVE") {
      throw httpError("Inactive devices cannot be used for enrollment", 400);
    }
    if (device.connectionMode !== "TCP" && device.connectionMode !== "ADMS") {
      throw httpError("Unsupported device connection mode for enrollment", 400);
    }
    if (device.connectionMode === "ADMS") {
      if (!String(device.serialNumber || "").trim()) {
        throw httpError("ADMS enrollment needs the device serial number", 400);
      }
    } else if (!device.ipAddress || !device.port) {
      throw httpError("Fingerprint enrollment needs a device LAN IP (COM)", 400);
    }
    return device;
  }

  const devices = await listAvailableDevices(
    { trainerId: trainer.id },
    access
  );
  if (!devices.length) {
    throw httpError("No active fingerprint device is available for this branch", 404);
  }
  return prisma.biometricDevice.findUniqueOrThrow({ where: { id: devices[0].id } });
}

async function executeEnrollment(session, access) {
  try {
    const trainer = await prisma.trainer.findUnique({
      where: { id: session.trainerId },
    });
    assertTrainerCanEnroll(trainer);
    assertBranch(access, trainer.branchId);

    const existing = await prisma.trainerBiometric.findFirst({
      where: {
        trainerId: trainer.id,
        enrollmentStatus: "ENROLLED",
        authorizationStatus: "ENABLED",
        deviceTemplateState: "ON_DEVICE",
      },
    });
    if (existing) {
      throw httpError("This trainer already has an active fingerprint enrollment", 409);
    }

    const device = await resolveDeviceForTrainer(
      trainer,
      session.deviceId,
      access
    );
    session.branchId = device.branchId;
    session.deviceId = device.id;

    const prior = await prisma.trainerBiometric.findUnique({
      where: {
        trainerId_deviceId: { trainerId: trainer.id, deviceId: device.id },
      },
    });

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
          fullName: trainer.fullName,
          code: trainer.trainerCode,
          trainerCode: trainer.trainerCode,
        },
        deviceUserId,
        fingerIndex: 0,
        session,
        onProgress: (progress) => applyProgress(session, progress),
        backupKind: "trainer",
        env: process.env,
      });
    } else {
      result = await withSdkDevice(async () => {
        const listed = await runEnrollmentWorker(
          {
            action: "list",
            ip: device.ipAddress,
            port: device.port,
            timeoutSeconds: 20,
          },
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
        const trainerName =
          trainer.fullName.replace(/[\r\n\t]/g, " ").trim() ||
          trainer.trainerCode ||
          "Trainer";

        return runEnrollmentWorker(
          {
            action: "enroll",
            ip: device.ipAddress,
            port: device.port,
            userId: deviceUserId,
            name: trainerName.slice(0, 24),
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
      if (prior) {
        saved = await prisma.trainerBiometric.update({
          where: { id: prior.id },
          data: {
            deviceUserId,
            status: "ACTIVE",
            enrollmentStatus: "ENROLLED",
            authorizationStatus: "ENABLED",
            deviceTemplateState: "ON_DEVICE",
            restoreRequiredUntilVerified: false,
            enrolledAt: new Date(),
          },
        });
      } else {
        saved = await prisma.trainerBiometric.create({
          data: {
            trainerId: trainer.id,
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
        `The fingerprint is on device user ${deviceUserId}, but it could not be linked to the trainer.`,
        500
      );
      failed.cause = error;
      throw failed;
    }

    let backupResult = null;
    if (useAdms || result.mode === "ADMS") {
      try {
        const { ensureAdmsFpBackupForMapping } = await import(
          "../adms/adms.ensure-fp-backup.js"
        );
        const pulled = await ensureAdmsFpBackupForMapping({
          device,
          mapping: saved,
          kind: "trainer",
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
        console.error(
          "[trainer-biometric] ADMS post-enroll backup failed:",
          backupError instanceof Error ? backupError.message : backupError
        );
      }
    } else {
      try {
        backupResult = await captureTrainerVerifiedBackup(
          prisma,
          saved.id,
          process.env
        );
      } catch (backupError) {
        console.error(
          "[trainer-biometric] post-enroll backup failed:",
          backupError instanceof Error ? backupError.message : backupError
        );
      }

      if (backupResult?.reason === "DUPLICATE_FINGERPRINT_TEMPLATE") {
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
          await prisma.trainerBiometric.delete({ where: { id: saved.id } });
        } catch {
          /* best effort */
        }
        throw httpError(
          `This fingerprint is already enrolled for ${backupResult.conflictMemberCode || "another person"}. Each person must use a different finger.`,
          409
        );
      }
    }

    session.state = "completed";
    session.deviceUserId = saved.deviceUserId;
    session.enrolledAt = saved.enrolledAt;
    session.message = "Trainer fingerprint enrolled successfully";
    session.error = null;
  } catch (error) {
    if (session.state !== "cancelled") session.state = "failed";
    session.error = error.message || "Trainer fingerprint enrollment failed";
    session.message = session.error;
  }
}

export { TRAINER_MENU_HINT };
