/**
 * User status → staff fingerprint delete / restore on the K40.
 * INACTIVE: delete-user (backup required). ACTIVE: restore-templates.
 */

import { withExclusiveDeviceOwnership } from "../device-exclusive-lock.js";
import {
  runEnrollmentWorker,
  withSdkDevice,
} from "../enrollment/enrollment.runtime.js";
import { prisma } from "../../../lib/prisma.js";
import { decryptStaffBackupFingers } from "./staff-biometric.backup.js";

const mappingInclude = {
  device: true,
  user: { select: { id: true, fullName: true, username: true, status: true } },
  activeBackup: true,
};

export function resolveStaffBiometricStatus(user, biometrics = []) {
  const rows = Array.isArray(biometrics) ? biometrics : [];
  const enrolled = rows.find(
    (b) => b && (b.enrollmentStatus === "ENROLLED" || b.deviceUserId)
  );
  if (!enrolled) {
    return {
      biometricStatus: "NOT_ENROLLED",
      canEnrollFingerprint: user?.status === "ACTIVE",
    };
  }
  const enabled =
    user?.status === "ACTIVE" &&
    enrolled.status === "ACTIVE" &&
    (enrolled.authorizationStatus ?? "ENABLED") === "ENABLED" &&
    (enrolled.deviceTemplateState ?? "ON_DEVICE") === "ON_DEVICE" &&
    !enrolled.restoreRequiredUntilVerified;
  return {
    biometricStatus: enabled ? "ENROLLED" : "DISABLED",
    canEnrollFingerprint: false,
    deviceUserId: enrolled.deviceUserId,
    mappingId: enrolled.id,
  };
}

export async function deactivateStaffBiometrics(userId, env = process.env) {
  const mappings = await prisma.userBiometric.findMany({
    where: { userId },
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
    (await prisma.userBiometricTemplateBackup.findFirst({
      where: {
        userBiometricId: mapping.id,
        status: { in: ["VERIFIED", "RESTORED", "DELETED_ON_DEVICE"] },
      },
      orderBy: { createdAt: "desc" },
    }));

  const device = mapping.device;
  const pin = String(mapping.deviceUserId || "").trim();
  const name =
    mapping.user?.fullName ||
    mapping.user?.username ||
    "Staff";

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
      await prisma.userBiometric.update({
        where: { id: mapping.id },
        data: {
          status: "INACTIVE",
          authorizationStatus: "DISABLED",
          restoreRequiredUntilVerified: true,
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
    await prisma.userBiometric.update({
      where: { id: mapping.id },
      data: {
        status: "INACTIVE",
        authorizationStatus: "DISABLED",
      },
    });
    return {
      mappingId: mapping.id,
      ok: false,
      reason: del?.code || del?.error || "DELETE_FAILED",
    };
  }

  const updates = [
    prisma.userBiometric.update({
      where: { id: mapping.id },
      data: {
        status: "INACTIVE",
        authorizationStatus: "DISABLED",
        deviceTemplateState: "REMOVED",
        restoreRequiredUntilVerified: true,
      },
    }),
  ];
  if (backup?.id) {
    updates.push(
      prisma.userBiometricTemplateBackup.update({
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

export async function reactivateStaffBiometrics(userId, env = process.env) {
  const mappings = await prisma.userBiometric.findMany({
    where: { userId },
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
    (await prisma.userBiometricTemplateBackup.findFirst({
      where: {
        userBiometricId: mapping.id,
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
    fingers = decryptStaffBackupFingers(backup, env);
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
    mapping.user?.fullName?.replace(/[\r\n\t]/g, " ").trim().slice(0, 24) ||
    mapping.user?.username ||
    "Staff";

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
    prisma.userBiometric.update({
      where: { id: mapping.id },
      data: {
        status: "ACTIVE",
        authorizationStatus: "ENABLED",
        enrollmentStatus: "ENROLLED",
        deviceTemplateState: "ON_DEVICE",
        restoreRequiredUntilVerified: false,
      },
    }),
    prisma.userBiometricTemplateBackup.update({
      where: { id: backup.id },
      data: {
        status: "RESTORED",
        restoredAt: now,
      },
    }),
  ]);

  if (mapping.activeBackupId !== backup.id) {
    await prisma.userBiometric.update({
      where: { id: mapping.id },
      data: { activeBackupId: backup.id },
    });
  }

  return { mappingId: mapping.id, ok: true, reason: null, restored: true };
}

export function scheduleStaffBiometricStatusSideEffects(userId, nextStatus) {
  void (async () => {
    try {
      if (nextStatus === "INACTIVE") {
        const results = await deactivateStaffBiometrics(userId);
        console.info(
          "[staff-biometric]",
          JSON.stringify({ event: "deactivate_after_status", userId, results })
        );
      } else if (nextStatus === "ACTIVE") {
        const results = await reactivateStaffBiometrics(userId);
        console.info(
          "[staff-biometric]",
          JSON.stringify({ event: "reactivate_after_status", userId, results })
        );
      }
    } catch (error) {
      console.error(
        "[staff-biometric] status side-effect failed:",
        error instanceof Error ? error.message : error
      );
    }
  })();
}
