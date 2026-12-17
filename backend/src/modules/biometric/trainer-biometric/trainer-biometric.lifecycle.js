/**
 * Trainer status → device fingerprint delete / restore.
 * INACTIVE: delete-user (backup required). ACTIVE: restore-templates from backup.
 */

import { withExclusiveDeviceOwnership } from "../device-exclusive-lock.js";
import {
  httpError,
  runEnrollmentWorker,
  withSdkDevice,
} from "../enrollment/enrollment.runtime.js";
import { prisma } from "../../../lib/prisma.js";
import { decryptTrainerBackupFingers } from "./trainer-biometric.backup.js";

const mappingInclude = {
  device: true,
  trainer: { select: { id: true, trainerCode: true, fullName: true, status: true } },
  activeBackup: true,
};

/**
 * Resolve display biometric status for a trainer + their mappings.
 */
export function resolveTrainerBiometricStatus(trainer, biometrics = []) {
  const rows = Array.isArray(biometrics) ? biometrics : [];
  const enrolled = rows.find((b) => b && b.enrollmentStatus === "ENROLLED");
  if (!enrolled) {
    return {
      biometricStatus: "NOT_ENROLLED",
      enrollmentStatus: "NOT_ENROLLED",
      authorizationStatus: "DISABLED",
      deviceTemplateState: null,
      restoreRequiredUntilVerified: false,
      canEnrollFingerprint: trainer?.status === "ACTIVE",
    };
  }
  const enabled =
    trainer?.status === "ACTIVE" &&
    enrolled.authorizationStatus === "ENABLED" &&
    enrolled.deviceTemplateState === "ON_DEVICE" &&
    !enrolled.restoreRequiredUntilVerified;
  return {
    biometricStatus: enabled ? "ENROLLED" : "DISABLED",
    enrollmentStatus: enrolled.enrollmentStatus,
    authorizationStatus: enrolled.authorizationStatus,
    deviceTemplateState: enrolled.deviceTemplateState,
    restoreRequiredUntilVerified: Boolean(enrolled.restoreRequiredUntilVerified),
    canEnrollFingerprint: false,
    deviceUserId: enrolled.deviceUserId,
    mappingId: enrolled.id,
  };
}

export async function loadTrainerBiometrics(trainerId) {
  return prisma.trainerBiometric.findMany({
    where: { trainerId },
    include: { device: { select: { id: true, name: true, serialNumber: true } } },
  });
}

/**
 * Delete fingerprint from device after trainer becomes INACTIVE.
 * ADMS: FP delete + Grp=0 (keep USERINFO). COM: delete-user when SDK available.
 */
export async function deactivateTrainerBiometrics(trainerId, env = process.env) {
  const mappings = await prisma.trainerBiometric.findMany({
    where: { trainerId, enrollmentStatus: "ENROLLED" },
    include: mappingInclude,
  });
  const results = [];
  for (const mapping of mappings) {
    results.push(await deactivateOneMapping(mapping, env));
  }
  return results;
}

async function deactivateOneMapping(mapping, env) {
  const backup =
    mapping.activeBackup ||
    (await prisma.trainerBiometricTemplateBackup.findFirst({
      where: {
        trainerBiometricId: mapping.id,
        status: { in: ["VERIFIED", "RESTORED", "DELETED_ON_DEVICE"] },
      },
      orderBy: { createdAt: "desc" },
    }));

  const device = mapping.device;
  const pin = String(mapping.deviceUserId || "").trim();
  const name =
    mapping.trainer?.fullName ||
    mapping.trainer?.trainerCode ||
    "Trainer";

  const { shouldUseAdmsPersonDevice, admsDisablePersonFingerprint } =
    await import("../adms/adms.person-device.js");
  const { isSdkWorkerAvailable } = await import(
    "../enrollment/enrollment.runtime.js"
  );
  const useAdms =
    shouldUseAdmsPersonDevice(device, env) || !isSdkWorkerAvailable();

  let del;
  if (useAdms) {
    del = await admsDisablePersonFingerprint({
      device,
      pin,
      name,
      env,
    });
  } else {
    if (!backup || backup.status === "INVALID") {
      await prisma.trainerBiometric.update({
        where: { id: mapping.id },
        data: {
          authorizationStatus: "DISABLED",
          restoreRequiredUntilVerified: true,
          status: "INACTIVE",
        },
      });
      return {
        mappingId: mapping.id,
        ok: false,
        reason: "NO_VERIFIED_BACKUP",
        skippedDevice: true,
      };
    }
    const ip = String(device.ipAddress || "").trim();
    const port = Number(device.port || 4370);
    const serial = String(device.serialNumber || "").trim();
    del = await withExclusiveDeviceOwnership(
      async () =>
        runEnrollmentWorker(
          {
            action: "delete-user",
            ip,
            port,
            userId: pin,
            confirmDelete: true,
            expectedIp: ip,
            expectedSerial: serial,
            timeoutSeconds: 90,
          },
          () => {}
        ),
      {
        serial,
        withSdkDevice,
        timeoutMs: 180_000,
        useCrossProcessLock: true,
      }
    );
  }

  if (!del?.ok) {
    await prisma.trainerBiometric.update({
      where: { id: mapping.id },
      data: {
        authorizationStatus: "DISABLED",
        status: "INACTIVE",
      },
    });
    return {
      mappingId: mapping.id,
      ok: false,
      reason: del?.code || del?.error || "DELETE_FAILED",
    };
  }

  const updates = [
    prisma.trainerBiometric.update({
      where: { id: mapping.id },
      data: {
        authorizationStatus: "DISABLED",
        deviceTemplateState: "REMOVED",
        restoreRequiredUntilVerified: true,
        status: "INACTIVE",
      },
    }),
  ];
  if (backup?.id) {
    updates.push(
      prisma.trainerBiometricTemplateBackup.update({
        where: { id: backup.id },
        data: {
          status: "DELETED_ON_DEVICE",
          deletedAt: new Date(),
        },
      })
    );
  }
  await prisma.$transaction(updates);

  return { mappingId: mapping.id, ok: true, reason: null, removed: true };
}

/**
 * Restore fingerprint when trainer returns to ACTIVE.
 */
export async function reactivateTrainerBiometrics(trainerId, env = process.env) {
  const mappings = await prisma.trainerBiometric.findMany({
    where: { trainerId, enrollmentStatus: "ENROLLED" },
    include: mappingInclude,
  });
  const results = [];
  for (const mapping of mappings) {
    results.push(await reactivateOneMapping(mapping, env));
  }
  return results;
}

async function reactivateOneMapping(mapping, env) {
  const backup =
    mapping.activeBackup ||
    (await prisma.trainerBiometricTemplateBackup.findFirst({
      where: {
        trainerBiometricId: mapping.id,
        status: { in: ["VERIFIED", "DELETED_ON_DEVICE", "RESTORED"] },
      },
      orderBy: { createdAt: "desc" },
    }));

  if (!backup) {
    return {
      mappingId: mapping.id,
      ok: false,
      reason: "NO_BACKUP",
      needsEnroll: true,
    };
  }

  let fingers;
  try {
    fingers = decryptTrainerBackupFingers(backup, env);
  } catch (error) {
    return {
      mappingId: mapping.id,
      ok: false,
      reason: error?.code || error?.message || "DECRYPT_FAILED",
    };
  }

  const device = mapping.device;
  const pin = String(mapping.deviceUserId || "").trim();
  const name =
    mapping.trainer?.fullName?.replace(/[\r\n\t]/g, " ").trim().slice(0, 24) ||
    mapping.trainer?.trainerCode ||
    "TRAINER";

  const { shouldUseAdmsPersonDevice, admsRestorePersonFingerprint } =
    await import("../adms/adms.person-device.js");
  const { isSdkWorkerAvailable } = await import(
    "../enrollment/enrollment.runtime.js"
  );
  const useAdms =
    shouldUseAdmsPersonDevice(device, env) || !isSdkWorkerAvailable();

  let restore;
  if (useAdms) {
    restore = await admsRestorePersonFingerprint({
      device,
      pin,
      name,
      fingers: fingers.map((f) => ({
        fingerIndex: Number(f.fingerIndex),
        flag: f.flag ?? 1,
        template: f.template,
      })),
      env,
    });
  } else {
    const ip = String(device.ipAddress || "").trim();
    const port = Number(device.port || 4370);
    const serial = String(device.serialNumber || "").trim();
    restore = await withExclusiveDeviceOwnership(
      async () =>
        runEnrollmentWorker(
          {
            action: "restore-templates",
            ip,
            port,
            userId: pin,
            name,
            fingers: fingers.map((f) => ({
              fingerIndex: Number(f.fingerIndex),
              flag: f.flag ?? 1,
              template: f.template,
            })),
            expectedIp: ip,
            expectedSerial: serial,
            timeoutSeconds: 120,
          },
          () => {}
        ),
      {
        serial,
        withSdkDevice,
        timeoutMs: 180_000,
        useCrossProcessLock: true,
      }
    );
  }

  for (const f of fingers) f.template = null;

  if (!restore?.ok) {
    return {
      mappingId: mapping.id,
      ok: false,
      reason: restore?.code || restore?.error || "RESTORE_FAILED",
    };
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.trainerBiometric.update({
      where: { id: mapping.id },
      data: {
        authorizationStatus: "ENABLED",
        deviceTemplateState: "ON_DEVICE",
        restoreRequiredUntilVerified: false,
        status: "ACTIVE",
      },
    }),
    prisma.trainerBiometricTemplateBackup.update({
      where: { id: backup.id },
      data: {
        status: "RESTORED",
        restoredAt: now,
      },
    }),
  ]);

  // Re-point active backup if needed
  if (mapping.activeBackupId !== backup.id) {
    await prisma.trainerBiometric.update({
      where: { id: mapping.id },
      data: { activeBackupId: backup.id },
    });
  }

  return { mappingId: mapping.id, ok: true, reason: null, restored: true };
}

/**
 * Fire-and-forget device ops after trainer status change (avoids HTTP timeout).
 */
export function scheduleTrainerBiometricStatusSideEffects(trainerId, nextStatus) {
  void (async () => {
    try {
      if (nextStatus === "INACTIVE") {
        const results = await deactivateTrainerBiometrics(trainerId);
        console.info(
          "[trainer-biometric]",
          JSON.stringify({ event: "deactivate_after_status", trainerId, results })
        );
      } else if (nextStatus === "ACTIVE") {
        const results = await reactivateTrainerBiometrics(trainerId);
        console.info(
          "[trainer-biometric]",
          JSON.stringify({ event: "reactivate_after_status", trainerId, results })
        );
      }
    } catch (error) {
      console.error(
        "[trainer-biometric] status side-effect failed:",
        error instanceof Error ? error.message : error
      );
    }
  })();
}

export function assertTrainerCanEnroll(trainer) {
  if (!trainer) throw httpError("Trainer not found", 404);
  if (trainer.status !== "ACTIVE") {
    throw httpError("Inactive trainers cannot enroll a fingerprint", 400);
  }
}
