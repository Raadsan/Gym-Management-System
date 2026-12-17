/**
 * OPERLOG fingerprint template upload (after ENROLL_FP / device sync).
 * Line format: FP PIN=x\tFID=y\tSize=n\tValid=1\tTMP=base64
 * Also accepts space-separated fields.
 *
 * Links templates to member, trainer, or staff (user) biometric mappings by PIN.
 */
import { prisma } from "../../../lib/prisma.js";
import { checksumTemplate } from "../biometric-poc/biometric-poc.crypto.js";
import {
  assertLifecycleKeyVersion,
  buildEncryptedFingersFromPlain,
  decryptAndVerifyBackupFingers,
  loadLifecycleEncryptionKey,
  resolveLifecycleKeyVersion,
} from "../lifecycle/lifecycle.crypto.js";
import { ensureProductionAllowlistEntry } from "../lifecycle/lifecycle.hardware-allowlist.js";
import { activateProductionBackup } from "../lifecycle/lifecycle.production-backup.js";
import { writeLifecycleAudit } from "../lifecycle/lifecycle.audit.js";
import { isBiometricLifecycleEnabled } from "../lifecycle/lifecycle.gates.js";

/**
 * @param {string} body
 * @returns {Array<{ pin: string, fingerIndex: number, size: number, valid: number, template: string }>}
 */
export function parseOperlogFpRecords(body) {
  const text = String(body || "");
  const records = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !/^FP\b/i.test(line)) continue;
    const pin = (line.match(/\bPIN=([^\s\t]+)/i) || [])[1];
    const fid = (line.match(/\bFID=(\d+)/i) || [])[1];
    const size = (line.match(/\bSize=(\d+)/i) || [])[1];
    const valid = (line.match(/\bValid=(\d+)/i) || [])[1];
    const tmp = (line.match(/\bTMP=(\S+)/i) || [])[1];
    if (!pin || fid == null || !tmp) continue;
    records.push({
      pin: String(pin).trim(),
      fingerIndex: Number(fid),
      size: size != null ? Number(size) : tmp.length,
      valid: valid != null ? Number(valid) : 1,
      template: String(tmp).trim(),
    });
  }
  return records;
}

/**
 * Resolve which biometric mapping owns this device PIN.
 * @returns {Promise<{ kind: 'member'|'trainer'|'staff', mapping: object }|null>}
 */
async function resolveMappingByPin(deviceId, pin) {
  const member = await prisma.memberBiometric.findFirst({
    where: {
      deviceId,
      deviceUserId: pin,
      enrollmentStatus: { not: "NOT_ENROLLED" },
    },
    include: { member: { select: { memberCode: true } } },
  });
  if (member) return { kind: "member", mapping: member };

  const trainer = await prisma.trainerBiometric.findFirst({
    where: {
      deviceId,
      deviceUserId: pin,
      enrollmentStatus: { not: "NOT_ENROLLED" },
    },
    include: { trainer: { select: { trainerCode: true, fullName: true } } },
  });
  if (trainer) return { kind: "trainer", mapping: trainer };

  const staff = await prisma.userBiometric.findFirst({
    where: {
      deviceId,
      deviceUserId: pin,
      enrollmentStatus: { not: "NOT_ENROLLED" },
    },
    include: { user: { select: { username: true, fullName: true } } },
  });
  if (staff) return { kind: "staff", mapping: staff };

  return null;
}

async function persistPersonBackup({
  kind,
  mapping,
  device,
  pin,
  plainFingers,
  built,
  env,
}) {
  const keyVersion = resolveLifecycleKeyVersion(env);
  const common = {
    deviceId: device.id,
    deviceUserId: pin,
    deviceSerialNumber: String(device.serialNumber || ""),
    fingerIndexes: built.fingerIndexes,
    encryptedFingers: built.encryptedFingers,
    envelopeChecksum: built.envelopeChecksum,
    keyVersion,
    templateFormat: "ADMS_OPERLOG_FP",
    status: "VERIFIED",
    verifiedAt: new Date(),
  };

  if (kind === "member") {
    const backupRow = { ...common, memberBiometricId: mapping.id };
    assertLifecycleKeyVersion(backupRow, env);
    const created = await prisma.memberBiometricTemplateBackup.create({
      data: backupRow,
    });
    await activateProductionBackup(prisma, {
      mappingId: mapping.id,
      backupId: created.id,
    });
    ensureProductionAllowlistEntry(
      {
        deviceId: device.id,
        ip: device.ipAddress || "0.0.0.0",
        serial: device.serialNumber,
        port: device.port || 4370,
        memberId: mapping.memberId,
        mappingId: mapping.id,
        memberCode: mapping.member?.memberCode || mapping.memberCode,
        pin,
        fingerIndexes: built.fingerIndexes,
      },
      env
    );
    await writeLifecycleAudit(prisma, {
      memberBiometricId: mapping.id,
      deviceId: device.id,
      deviceUserId: pin,
      backupId: created.id,
      operation: "BACKUP_VERIFY",
      success: true,
      applied: false,
      dryRun: true,
      detail: JSON.stringify({
        source: "ADMS_OPERLOG_FP",
        fingerIndexes: built.fingerIndexes,
      }),
    });
    return created;
  }

  if (kind === "trainer") {
    const backupRow = { ...common, trainerBiometricId: mapping.id };
    assertLifecycleKeyVersion(backupRow, env);
    const created = await prisma.trainerBiometricTemplateBackup.create({
      data: backupRow,
    });
    await prisma.trainerBiometric.update({
      where: { id: mapping.id },
      data: { activeBackupId: created.id },
    });
    return created;
  }

  // staff
  const backupRow = { ...common, userBiometricId: mapping.id };
  assertLifecycleKeyVersion(backupRow, env);
  const created = await prisma.userBiometricTemplateBackup.create({
    data: backupRow,
  });
  await prisma.userBiometric.update({
    where: { id: mapping.id },
    data: { activeBackupId: created.id },
  });
  return created;
}

/**
 * Persist OPERLOG FP templates as verified lifecycle backups (enables renew/active restore).
 * @param {object} device
 * @param {string} body
 */
export async function processOperlogFpUpload(device, body, env = process.env) {
  const records = parseOperlogFpRecords(body);
  const summary = {
    received: records.length,
    backedUp: 0,
    skipped: 0,
    errors: 0,
    pins: [],
  };
  if (!records.length) {
    return { summary, ackBody: "OK" };
  }
  if (!isBiometricLifecycleEnabled(env)) {
    summary.skipped = records.length;
    return { summary, ackBody: `OK: ${records.length}` };
  }

  /** @type {Map<string, typeof records>} */
  const byPin = new Map();
  for (const rec of records) {
    const list = byPin.get(rec.pin) || [];
    list.push(rec);
    byPin.set(rec.pin, list);
  }

  let key;
  try {
    key = loadLifecycleEncryptionKey(env);
  } catch {
    summary.errors = records.length;
    return { summary, ackBody: `OK: ${records.length}` };
  }

  for (const [pin, fingers] of byPin) {
    try {
      const resolved = await resolveMappingByPin(device.id, pin);
      if (!resolved) {
        summary.skipped += fingers.length;
        continue;
      }
      const { kind, mapping } = resolved;
      if (mapping.activeBackupId) {
        summary.skipped += fingers.length;
        continue;
      }

      const plainFingers = fingers
        .filter((f) => f.valid !== 0 && f.template)
        .map((f) => ({
          fingerIndex: Number(f.fingerIndex),
          flag: 1,
          length: f.size || f.template.length,
          template: f.template,
          plaintextSha256: checksumTemplate(f.template),
        }));
      if (!plainFingers.length) {
        summary.skipped += fingers.length;
        continue;
      }

      const built = buildEncryptedFingersFromPlain(plainFingers, key);
      decryptAndVerifyBackupFingers(
        {
          encryptedFingers: built.encryptedFingers,
          envelopeChecksum: built.envelopeChecksum,
        },
        key
      );

      await persistPersonBackup({
        kind,
        mapping,
        device,
        pin,
        plainFingers,
        built,
        env,
      });

      summary.backedUp += plainFingers.length;
      summary.pins.push(pin);
      for (const p of plainFingers) p.template = null;
    } catch (error) {
      summary.errors += fingers.length;
      console.error(
        "[adms-operlog-fp]",
        JSON.stringify({
          deviceId: device.id,
          pin,
          error: error?.message || String(error),
        })
      );
    }
  }

  return { summary, ackBody: `OK: ${records.length}` };
}
