/**
 * Production backup-capture workflow (code preparation only).
 *
 * Does NOT connect to K40, export templates, or write DB rows by itself.
 * Callers must supply an already-exported plain finger from a controlled
 * operator-approved script after migrations + dedicated key are in place.
 *
 * Defaults: markActive=false — activation is a separate explicit step.
 * Never logs templates or keys.
 */

import {
  assertLifecycleKeyVersion,
  buildEncryptedFingersFromPlain,
  checksumTemplate,
  decryptAndVerifyBackupFingers,
  loadLifecycleEncryptionKey,
  resolveLifecycleKeyVersion,
} from "./lifecycle.crypto.js";
import {
  assertLifecycleHardwareTargetAllowed,
  resolveLifecycleHwAllowlist,
} from "./lifecycle.hardware-allowlist.js";
import { isBiometricLifecycleEnabled } from "./lifecycle.gates.js";

const MIN_TEMPLATE_CHARS = 200;
const MAX_TEMPLATE_CHARS = 20000;

/**
 * Reject placeholder / synthetic / empty GetUserTmpExStr payloads.
 */
export function assertRealFingerprintTemplate(templateStr, { fingerIndex = 0 } = {}) {
  const raw = String(templateStr ?? "");
  if (!raw.trim()) {
    const err = new Error("Fingerprint template is empty");
    err.code = "TEMPLATE_EMPTY";
    throw err;
  }
  if (raw.length < MIN_TEMPLATE_CHARS || raw.length > MAX_TEMPLATE_CHARS) {
    const err = new Error("Fingerprint template length is not plausible for GetUserTmpExStr");
    err.code = "TEMPLATE_LENGTH_IMPLAUSIBLE";
    err.detail = { length: raw.length, fingerIndex };
    throw err;
  }
  const lowered = raw.toLowerCase();
  if (
    lowered.includes("placeholder") ||
    lowered.includes("synthetic") ||
    lowered.includes("test-template") ||
    lowered === "x".repeat(raw.length)
  ) {
    const err = new Error("Fingerprint template looks synthetic/placeholder");
    err.code = "TEMPLATE_SYNTHETIC";
    throw err;
  }
  return {
    fingerIndex: Number(fingerIndex),
    length: raw.length,
    plaintextSha256: checksumTemplate(raw),
  };
}

/**
 * Build a VERIFIED-ready encrypted backup payload without writing to DB.
 * markActive defaults to false — caller must activate after operator review.
 */
export function prepareProductionBackupPayload({
  mapping,
  device,
  plainFingers,
  env = process.env,
  markActive = false,
} = {}) {
  if (!isBiometricLifecycleEnabled(env)) {
    const err = new Error("Lifecycle must be enabled to prepare production backups");
    err.code = "LIFECYCLE_DISABLED";
    throw err;
  }
  if (markActive !== false && markActive !== true) {
    markActive = false;
  }

  const allowlist = resolveLifecycleHwAllowlist(env);
  assertLifecycleHardwareTargetAllowed(
    {
      ip: device?.ipAddress,
      serial: device?.serialNumber,
      port: device?.port,
      deviceId: device?.id || mapping?.deviceId,
      memberId: mapping?.memberId,
      mappingId: mapping?.id,
      memberCode: mapping?.memberCode,
      deviceUserId: mapping?.deviceUserId,
      fingerIndexes: (plainFingers || []).map((f) => Number(f.fingerIndex)),
    },
    allowlist
  );

  const key = loadLifecycleEncryptionKey(env);
  const keyVersion = resolveLifecycleKeyVersion(env);
  const normalized = [];
  for (const f of plainFingers || []) {
    const meta = assertRealFingerprintTemplate(f.template, {
      fingerIndex: f.fingerIndex,
    });
    normalized.push({
      fingerIndex: meta.fingerIndex,
      flag: f.flag ?? 1,
      length: f.length ?? meta.length,
      template: f.template,
      plaintextSha256: meta.plaintextSha256,
    });
  }
  if (!normalized.length) {
    const err = new Error("No fingerprint fingers provided for backup");
    err.code = "TEMPLATE_EMPTY";
    throw err;
  }

  const built = buildEncryptedFingersFromPlain(normalized, key);
  // Independent decrypt-and-verify before returning VERIFIED candidate.
  const verified = decryptAndVerifyBackupFingers(
    {
      encryptedFingers: built.encryptedFingers,
      envelopeChecksum: built.envelopeChecksum,
    },
    key
  );
  for (const f of verified) {
    const expected = normalized.find((n) => Number(n.fingerIndex) === Number(f.fingerIndex));
    if (!expected || expected.plaintextSha256 !== f.plaintextSha256) {
      const err = new Error("Independent decrypt SHA-256 mismatch");
      err.code = "BACKUP_VERIFY_SHA_MISMATCH";
      throw err;
    }
    f.template = null;
  }

  const backupRow = {
    memberBiometricId: mapping.id,
    deviceId: device.id,
    deviceUserId: String(mapping.deviceUserId),
    deviceSerialNumber: String(device.serialNumber),
    fingerIndexes: built.fingerIndexes,
    encryptedFingers: built.encryptedFingers,
    envelopeChecksum: built.envelopeChecksum,
    keyVersion,
    templateFormat: "GetUserTmpExStr",
    status: "VERIFIED",
    verifiedAt: new Date(),
  };
  assertLifecycleKeyVersion(backupRow, env);

  return {
    backupRow,
    markActive: markActive === true,
    preservePreviousBackups: true,
    activationRequired: markActive !== true,
    note:
      "Operator must review then call activateProductionBackup; markActive defaults to false",
  };
}

/**
 * Explicit activation step — sets activeBackupId only after operator review.
 * Preserves previous backups (does not delete).
 */
export async function activateProductionBackup(
  db,
  { mappingId, backupId, env = process.env } = {}
) {
  if (!mappingId || !backupId) {
    const err = new Error("mappingId and backupId are required");
    err.code = "BACKUP_ACTIVATE_INPUT";
    throw err;
  }
  const backup = await db.memberBiometricTemplateBackup.findUnique({
    where: { id: backupId },
  });
  if (!backup || backup.memberBiometricId !== mappingId) {
    const err = new Error("Backup does not belong to mapping");
    err.code = "BACKUP_ACTIVATE_MISMATCH";
    throw err;
  }
  if (backup.status !== "VERIFIED" && backup.status !== "DELETED_ON_DEVICE") {
    const err = new Error("Only VERIFIED (or DELETED_ON_DEVICE) backups may be activated");
    err.code = "BACKUP_NOT_VERIFIED";
    throw err;
  }
  const updated = await db.memberBiometric.update({
    where: { id: mappingId },
    data: { activeBackupId: backupId },
  });

  // Fleet automatic lifecycle: verified backup ⇒ exact allowlist entry so
  // expire-delete / renew-restore APPLY is not blocked for new enrollments.
  try {
    const { ensureProductionAllowlistEntry } = await import(
      "./lifecycle.hardware-allowlist.js"
    );
    const mapping = await db.memberBiometric.findUnique({
      where: { id: mappingId },
      include: {
        device: true,
        member: { select: { memberCode: true } },
      },
    });
    if (mapping?.device) {
      ensureProductionAllowlistEntry(
        {
          deviceId: mapping.deviceId,
          ip: mapping.device.ipAddress,
          serial: mapping.device.serialNumber,
          port: mapping.device.port,
          memberId: mapping.memberId,
          mappingId: mapping.id,
          memberCode: mapping.member?.memberCode,
          pin: mapping.deviceUserId,
          fingerIndexes: backup.fingerIndexes || [0],
        },
        env
      );
    }
  } catch (error) {
    console.error(
      "[biometric-lifecycle] auto-allowlist after backup activate failed:",
      error instanceof Error ? error.message : error
    );
  }

  return updated;
}
