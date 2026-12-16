/**
 * Automatic verified backup capture after enrollment (Phase 8N.17).
 *
 * Uses the same exclusive-lock + export-templates path as Phase 8N.10/16
 * operator scripts. Does not require ENABLED/APPLY/pilot — backups are a
 * safety prerequisite for expire-delete and must not depend on hardware APPLY.
 *
 * Never deletes/restores templates. Never changes authorization.
 * Never logs plaintext templates or keys.
 */

import {
  assertLifecycleKeyVersion,
  buildEncryptedFingersFromPlain,
  decryptAndVerifyBackupFingers,
  loadLifecycleEncryptionKey,
  resolveLifecycleKeyVersion,
} from "./lifecycle.crypto.js";
import {
  activateProductionBackup,
  assertRealFingerprintTemplate,
} from "./lifecycle.production-backup.js";
import { writeLifecycleAudit } from "./lifecycle.audit.js";
import { withExclusiveDeviceOwnership } from "../device-exclusive-lock.js";

export function isBiometricLifecycleAutoBackupEnabled(env = process.env) {
  const flag = String(env.ZK_BIOMETRIC_LIFECYCLE_AUTO_BACKUP || "true").toLowerCase();
  if (flag === "false" || flag === "0" || flag === "off") return false;
  return true;
}

/**
 * Find another enrolled mapping on the same device whose active (or latest)
 * backup already stores one of the given plaintext template SHAs.
 *
 * @returns {Promise<null | { memberCode: string, pin: string, mappingId: string, sha: string }>}
 */
export async function findFingerprintShaConflict(
  db,
  { shas = [], excludeMappingId = null, deviceId = null } = {}
) {
  const wanted = [
    ...new Set(
      (shas || [])
        .map((s) => String(s || "").trim().toLowerCase())
        .filter((s) => s.length >= 32)
    ),
  ];
  if (!wanted.length) return null;

  const backups = await db.memberBiometricTemplateBackup.findMany({
    where: {
      ...(deviceId ? { deviceId: String(deviceId) } : {}),
      ...(excludeMappingId
        ? { memberBiometricId: { not: String(excludeMappingId) } }
        : {}),
      status: { in: ["VERIFIED", "DELETED_ON_DEVICE", "RESTORED", "STORED"] },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      memberBiometricId: true,
      deviceUserId: true,
      encryptedFingers: true,
      memberBiometric: {
        select: {
          id: true,
          deviceUserId: true,
          member: { select: { memberCode: true } },
        },
      },
    },
  });

  const seenMapping = new Set();
  for (const row of backups) {
    const mappingId = String(row.memberBiometricId || "");
    if (!mappingId || seenMapping.has(mappingId)) continue;
    seenMapping.add(mappingId);
    const fingers = Array.isArray(row.encryptedFingers) ? row.encryptedFingers : [];
    for (const f of fingers) {
      const sha = String(f?.plaintextSha256 || "")
        .trim()
        .toLowerCase();
      if (sha && wanted.includes(sha)) {
        return {
          mappingId,
          memberCode: row.memberBiometric?.member?.memberCode || "UNKNOWN",
          pin: String(row.deviceUserId || row.memberBiometric?.deviceUserId || ""),
          sha,
        };
      }
    }
  }
  return null;
}

/**
 * Capture → encrypt → verify → activate for one mapping.
 * Idempotent: if activeBackupId already set, returns { skipped: true, reason }.
 *
 * @param {import("@prisma/client").PrismaClient} db
 * @param {{ mappingId: string, env?: NodeJS.ProcessEnv, withSdkDevice?: Function, runEnrollmentWorker?: Function, lockTimeoutMs?: number }} opts
 */
export async function captureVerifiedBackupForMapping(
  db,
  {
    mappingId,
    env = process.env,
    withSdkDevice = null,
    runEnrollmentWorker = null,
    lockTimeoutMs = 180_000,
  } = {}
) {
  if (!mappingId) {
    const err = new Error("mappingId is required");
    err.code = "BACKUP_CAPTURE_INPUT";
    throw err;
  }
  if (!isBiometricLifecycleAutoBackupEnabled(env)) {
    return { skipped: true, reason: "AUTO_BACKUP_DISABLED", backupId: null };
  }

  let key;
  try {
    key = loadLifecycleEncryptionKey(env);
  } catch (error) {
    return {
      skipped: true,
      reason: error?.code || "CRYPTO_KEY_UNAVAILABLE",
      backupId: null,
    };
  }
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    return { skipped: true, reason: "CRYPTO_KEY_INVALID", backupId: null };
  }
  const keyVersion = resolveLifecycleKeyVersion(env);

  const mapping = await db.memberBiometric.findUnique({
    where: { id: mappingId },
    include: {
      device: true,
      member: { select: { memberCode: true, fullName: true } },
    },
  });
  if (!mapping) {
    const err = new Error("Mapping not found");
    err.code = "MAPPING_NOT_FOUND";
    throw err;
  }
  if (mapping.activeBackupId) {
    return {
      skipped: true,
      reason: "ACTIVE_BACKUP_EXISTS",
      backupId: mapping.activeBackupId,
    };
  }
  if (mapping.enrollmentStatus === "NOT_ENROLLED") {
    return { skipped: true, reason: "NOT_ENROLLED", backupId: null };
  }

  const device = mapping.device;
  if (!device || String(device.status) !== "ACTIVE") {
    return { skipped: true, reason: "DEVICE_INACTIVE", backupId: null };
  }
  const ip = String(device.ipAddress || "").trim();
  const port = Number(device.port || 4370);
  const serial = String(device.serialNumber || "").trim();
  const pin = String(mapping.deviceUserId || "").trim();
  if (!ip || !serial || !pin) {
    return { skipped: true, reason: "DEVICE_IDENTITY_INCOMPLETE", backupId: null };
  }

  const sdk =
    withSdkDevice ||
    (await import("../enrollment/enrollment.runtime.js")).withSdkDevice;
  const worker =
    runEnrollmentWorker ||
    (await import("../enrollment/enrollment.runtime.js")).runEnrollmentWorker;

  const exportResult = await withExclusiveDeviceOwnership(
    async () =>
      worker(
        {
          action: "export-templates",
          ip,
          port,
          userId: pin,
          expectedIp: ip,
          expectedSerial: serial,
          timeoutSeconds: 90,
        },
        () => {}
      ),
    {
      serial,
      withSdkDevice: sdk,
      timeoutMs: lockTimeoutMs,
      useCrossProcessLock: true,
    }
  );

  if (!exportResult?.ok) {
    await writeLifecycleAudit(db, {
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: pin,
      operation: "BACKUP_VERIFY",
      success: false,
      applied: false,
      dryRun: true,
      errorMessage: exportResult?.code || exportResult?.error || "EXPORT_FAILED",
      detail: JSON.stringify({ phase: "8N.17_auto_backup", pin }),
    });
    return {
      skipped: false,
      ok: false,
      reason: exportResult?.code || "EXPORT_FAILED",
      backupId: null,
    };
  }

  const fingers = (exportResult.fingers || []).filter((f) => f?.template);
  if (!fingers.length) {
    return { skipped: false, ok: false, reason: "NO_TEMPLATES", backupId: null };
  }

  const plainFingers = [];
  for (const f of fingers) {
    const meta = assertRealFingerprintTemplate(f.template, {
      fingerIndex: f.fingerIndex,
    });
    plainFingers.push({
      fingerIndex: meta.fingerIndex,
      flag: f.flag ?? 1,
      length: f.length ?? meta.length,
      template: f.template,
      plaintextSha256: meta.plaintextSha256,
    });
  }

  // Fail closed: K40 1:N breaks when the same biometric bytes exist on two PINs
  // ("Please try again"). Block activating a backup that collides with another member.
  const conflict = await findFingerprintShaConflict(db, {
    shas: plainFingers.map((f) => f.plaintextSha256),
    excludeMappingId: mapping.id,
    deviceId: mapping.deviceId,
  });
  if (conflict) {
    for (const p of plainFingers) p.template = null;
    await writeLifecycleAudit(db, {
      memberBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: pin,
      operation: "BACKUP_VERIFY",
      success: false,
      applied: false,
      dryRun: true,
      errorMessage: "DUPLICATE_FINGERPRINT_TEMPLATE",
      detail: JSON.stringify({
        phase: "8N.17_auto_backup",
        pin,
        conflictMemberCode: conflict.memberCode,
        conflictPin: conflict.pin,
      }),
    });
    return {
      skipped: false,
      ok: false,
      reason: "DUPLICATE_FINGERPRINT_TEMPLATE",
      backupId: null,
      conflictMemberCode: conflict.memberCode,
      conflictPin: conflict.pin,
    };
  }

  const built = buildEncryptedFingersFromPlain(plainFingers, key);
  const roundTrip = decryptAndVerifyBackupFingers(
    {
      encryptedFingers: built.encryptedFingers,
      envelopeChecksum: built.envelopeChecksum,
    },
    key
  );
  for (const rt of roundTrip) {
    const expected = plainFingers.find(
      (p) => Number(p.fingerIndex) === Number(rt.fingerIndex)
    );
    if (!expected || expected.plaintextSha256 !== rt.plaintextSha256) {
      return {
        skipped: false,
        ok: false,
        reason: "BACKUP_VERIFY_SHA_MISMATCH",
        backupId: null,
      };
    }
    rt.template = null;
  }
  for (const p of plainFingers) p.template = null;

  const race = await db.memberBiometric.findUnique({
    where: { id: mapping.id },
    select: {
      activeBackupId: true,
      authorizationStatus: true,
      deviceTemplateState: true,
      restoreRequiredUntilVerified: true,
      enrollmentStatus: true,
    },
  });
  if (race?.activeBackupId) {
    return {
      skipped: true,
      reason: "ACTIVE_BACKUP_EXISTS",
      backupId: race.activeBackupId,
    };
  }

  const backupRow = {
    memberBiometricId: mapping.id,
    deviceId: mapping.deviceId,
    deviceUserId: pin,
    deviceSerialNumber: serial,
    fingerIndexes: built.fingerIndexes,
    encryptedFingers: built.encryptedFingers,
    envelopeChecksum: built.envelopeChecksum,
    keyVersion,
    templateFormat: "GetUserTmpExStr",
    status: "VERIFIED",
    verifiedAt: new Date(),
  };
  assertLifecycleKeyVersion(backupRow, env);

  const created = await db.memberBiometricTemplateBackup.create({ data: backupRow });

  await writeLifecycleAudit(db, {
    memberBiometricId: mapping.id,
    deviceId: mapping.deviceId,
    deviceUserId: pin,
    backupId: created.id,
    operation: "BACKUP_VERIFY",
    success: true,
    applied: false,
    dryRun: true,
    detail: JSON.stringify({
      phase: "8N.17_auto_backup",
      memberCode: mapping.member?.memberCode || null,
      fingerIndexes: built.fingerIndexes,
      automatic: true,
    }),
  });

  const reloaded = await db.memberBiometricTemplateBackup.findUnique({
    where: { id: created.id },
  });
  decryptAndVerifyBackupFingers(reloaded, key);

  await activateProductionBackup(db, {
    mappingId: mapping.id,
    backupId: created.id,
  });

  const after = await db.memberBiometric.findUnique({
    where: { id: mapping.id },
    select: {
      activeBackupId: true,
      authorizationStatus: true,
      deviceTemplateState: true,
      restoreRequiredUntilVerified: true,
      enrollmentStatus: true,
    },
  });

  // Fail closed if activation somehow flipped auth/template (should not happen).
  if (
    after.authorizationStatus !== race.authorizationStatus ||
    after.deviceTemplateState !== race.deviceTemplateState ||
    after.restoreRequiredUntilVerified !== race.restoreRequiredUntilVerified ||
    after.enrollmentStatus !== race.enrollmentStatus
  ) {
    const err = new Error("Backup activation mutated unexpected mapping fields");
    err.code = "BACKUP_ACTIVATE_SIDE_EFFECT";
    throw err;
  }

  return {
    skipped: false,
    ok: true,
    reason: null,
    backupId: created.id,
    fingerIndexes: built.fingerIndexes,
    activeBackupId: after.activeBackupId,
  };
}

/**
 * Best-effort post-enroll hook. Enrollment success is not rolled back on failure.
 */
export async function tryCaptureVerifiedBackupAfterEnrollment(db, mappingId, env = process.env) {
  try {
    const result = await captureVerifiedBackupForMapping(db, { mappingId, env });
    console.info(
      "[biometric-lifecycle]",
      JSON.stringify({
        event: "auto_backup_after_enroll",
        mappingId,
        ok: result.ok !== false || result.skipped === true,
        skipped: Boolean(result.skipped),
        reason: result.reason || null,
        backupId: result.backupId || null,
      })
    );
    return result;
  } catch (error) {
    console.error(
      "[biometric-lifecycle] auto_backup_after_enroll failed:",
      error instanceof Error ? error.message : error
    );
    return {
      skipped: false,
      ok: false,
      reason: error?.code || "AUTO_BACKUP_EXCEPTION",
      backupId: null,
    };
  }
}
