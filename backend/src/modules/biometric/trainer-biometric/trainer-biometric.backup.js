/**
 * Trainer fingerprint backup capture / restore helpers.
 * Reuses lifecycle crypto + enrollment worker; never writes MemberBiometric backups.
 */

import { withExclusiveDeviceOwnership } from "../device-exclusive-lock.js";
import {
  runEnrollmentWorker,
  withSdkDevice,
} from "../enrollment/enrollment.runtime.js";
import {
  buildEncryptedFingersFromPlain,
  decryptAndVerifyBackupFingers,
  loadLifecycleEncryptionKey,
  resolveLifecycleKeyVersion,
} from "../lifecycle/lifecycle.crypto.js";
import { assertRealFingerprintTemplate } from "../lifecycle/lifecycle.production-backup.js";
import { findFingerprintShaConflict } from "../lifecycle/lifecycle.auto-backup.js";

/**
 * Capture verified encrypted backup for a trainer mapping (export → encrypt → activate).
 * @param {import("@prisma/client").PrismaClient} db
 * @param {string} mappingId
 * @param {NodeJS.ProcessEnv} [env]
 */
export async function captureTrainerVerifiedBackup(db, mappingId, env = process.env) {
  const mapping = await db.trainerBiometric.findUnique({
    where: { id: mappingId },
    include: {
      device: true,
      trainer: { select: { trainerCode: true, fullName: true } },
    },
  });
  if (!mapping) {
    return { ok: false, reason: "MAPPING_NOT_FOUND", backupId: null };
  }
  if (mapping.activeBackupId) {
    return {
      ok: true,
      skipped: true,
      reason: "ACTIVE_BACKUP_EXISTS",
      backupId: mapping.activeBackupId,
    };
  }

  let key;
  try {
    key = loadLifecycleEncryptionKey(env);
  } catch (error) {
    return {
      ok: false,
      reason: error?.code || "CRYPTO_KEY_UNAVAILABLE",
      backupId: null,
    };
  }

  const device = mapping.device;
  const ip = String(device?.ipAddress || "").trim();
  const port = Number(device?.port || 4370);
  const serial = String(device?.serialNumber || "").trim();
  const pin = String(mapping.deviceUserId || "").trim();
  if (!ip || !serial || !pin) {
    return { ok: false, reason: "DEVICE_IDENTITY_INCOMPLETE", backupId: null };
  }

  const exportResult = await withExclusiveDeviceOwnership(
    async () =>
      runEnrollmentWorker(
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
      withSdkDevice,
      timeoutMs: 180_000,
      useCrossProcessLock: true,
    }
  );

  if (!exportResult?.ok) {
    return {
      ok: false,
      reason: exportResult?.code || "EXPORT_FAILED",
      backupId: null,
    };
  }

  const fingers = (exportResult.fingers || []).filter((f) => f?.template);
  if (!fingers.length) {
    return { ok: false, reason: "NO_TEMPLATES", backupId: null };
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

  const conflict = await findFingerprintShaConflict(db, {
    shas: plainFingers.map((f) => f.plaintextSha256),
    deviceId: mapping.deviceId,
  });
  if (conflict) {
    for (const p of plainFingers) p.template = null;
    return {
      ok: false,
      reason: "DUPLICATE_FINGERPRINT_TEMPLATE",
      backupId: null,
      conflictMemberCode: conflict.memberCode,
      conflictPin: conflict.pin,
    };
  }

  // Also check existing trainer backups for the same SHA.
  const trainerConflict = await findTrainerFingerprintShaConflict(db, {
    shas: plainFingers.map((f) => f.plaintextSha256),
    excludeMappingId: mapping.id,
    deviceId: mapping.deviceId,
  });
  if (trainerConflict) {
    for (const p of plainFingers) p.template = null;
    return {
      ok: false,
      reason: "DUPLICATE_FINGERPRINT_TEMPLATE",
      backupId: null,
      conflictMemberCode: trainerConflict.trainerCode,
      conflictPin: trainerConflict.pin,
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
      return { ok: false, reason: "BACKUP_VERIFY_SHA_MISMATCH", backupId: null };
    }
    rt.template = null;
  }
  for (const p of plainFingers) p.template = null;

  const keyVersion = resolveLifecycleKeyVersion(env);
  const now = new Date();
  const backup = await db.trainerBiometricTemplateBackup.create({
    data: {
      trainerBiometricId: mapping.id,
      deviceId: mapping.deviceId,
      deviceUserId: pin,
      deviceSerialNumber: serial,
      fingerIndexes: plainFingers.map((f) => f.fingerIndex),
      encryptedFingers: built.encryptedFingers,
      envelopeChecksum: built.envelopeChecksum,
      keyVersion,
      templateFormat: "GetUserTmpExStr",
      status: "VERIFIED",
      verifiedAt: now,
    },
  });

  await db.trainerBiometric.update({
    where: { id: mapping.id },
    data: { activeBackupId: backup.id },
  });

  return { ok: true, skipped: false, reason: null, backupId: backup.id };
}

async function findTrainerFingerprintShaConflict(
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

  const backups = await db.trainerBiometricTemplateBackup.findMany({
    where: {
      ...(deviceId ? { deviceId: String(deviceId) } : {}),
      ...(excludeMappingId
        ? { trainerBiometricId: { not: String(excludeMappingId) } }
        : {}),
      status: { in: ["VERIFIED", "DELETED_ON_DEVICE", "RESTORED", "STORED"] },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      trainerBiometricId: true,
      deviceUserId: true,
      encryptedFingers: true,
      trainerBiometric: {
        select: {
          deviceUserId: true,
          trainer: { select: { trainerCode: true } },
        },
      },
    },
  });

  const seen = new Set();
  for (const row of backups) {
    const mappingId = String(row.trainerBiometricId || "");
    if (!mappingId || seen.has(mappingId)) continue;
    seen.add(mappingId);
    const fingers = Array.isArray(row.encryptedFingers) ? row.encryptedFingers : [];
    for (const f of fingers) {
      const sha = String(f?.plaintextSha256 || "")
        .trim()
        .toLowerCase();
      if (sha && wanted.includes(sha)) {
        return {
          mappingId,
          trainerCode: row.trainerBiometric?.trainer?.trainerCode || "UNKNOWN",
          pin: String(row.deviceUserId || row.trainerBiometric?.deviceUserId || ""),
          sha,
        };
      }
    }
  }
  return null;
}

/**
 * Decrypt active backup fingers to plain templates for restore.
 */
export function decryptTrainerBackupFingers(backup, env = process.env) {
  const key = loadLifecycleEncryptionKey(env);
  return decryptAndVerifyBackupFingers(
    {
      encryptedFingers: backup.encryptedFingers,
      envelopeChecksum: backup.envelopeChecksum,
    },
    key
  );
}
