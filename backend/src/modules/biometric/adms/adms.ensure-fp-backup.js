/**
 * Ensure a verified FP template backup exists for an ADMS member mapping.
 * Asks the device to push templates (CHECK → OPERLOG FP), then polls DB.
 */
import { prisma } from "../../../lib/prisma.js";
import {
  buildCheckCommand,
  enqueueAdmsCommand,
  waitForAdmsCommand,
} from "./adms.commands.js";
import { isVerifiedBackup, isRestorableBackup } from "../lifecycle/lifecycle.orchestration.js";

async function loadLatestBackup(mappingId) {
  if (!mappingId) return null;
  const mapping = await prisma.memberBiometric.findUnique({
    where: { id: mappingId },
    include: { activeBackup: true },
  });
  if (isVerifiedBackup(mapping?.activeBackup) || isRestorableBackup(mapping?.activeBackup)) {
    return mapping.activeBackup;
  }
  return prisma.memberBiometricTemplateBackup.findFirst({
    where: {
      memberBiometricId: mappingId,
      status: { in: ["VERIFIED", "DELETED_ON_DEVICE", "RESTORED"] },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * @param {{ device: object, mapping: object, env?: NodeJS.ProcessEnv, timeoutMs?: number, forceCheck?: boolean }} opts
 * @returns {Promise<{ ok: boolean, backup: object|null, code?: string, error?: string }>}
 */
export async function ensureAdmsFpBackupForMapping({
  device,
  mapping,
  env = process.env,
  timeoutMs = 90_000,
  forceCheck = false,
} = {}) {
  const mappingId = mapping?.id;
  const sn = String(device?.serialNumber || "").trim();
  if (!mappingId || !sn) {
    return { ok: false, backup: null, code: "MISSING_TARGET", error: "mapping/device serial required" };
  }

  if (!forceCheck) {
    const existing = await loadLatestBackup(mappingId);
    if (isVerifiedBackup(existing) || isRestorableBackup(existing)) {
      return { ok: true, backup: existing, code: "ALREADY_PRESENT" };
    }
  }

  let cmd;
  try {
    cmd = await enqueueAdmsCommand({
      sn,
      body: buildCheckCommand(),
      deviceId: device.id || null,
      jobId: null,
      purpose: "CHECK_PULL_FP",
    });
  } catch (error) {
    return {
      ok: false,
      backup: null,
      code: "CHECK_ENQUEUE_FAILED",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  // Device ACK for CHECK is optional — OPERLOG may arrive slightly after.
  try {
    await waitForAdmsCommand(cmd.cmdId, Math.min(30_000, Number(timeoutMs) || 90_000));
  } catch {
    // continue polling for OPERLOG-backed row even if CHECK ACK times out
  }

  const deadline = Date.now() + Math.max(10_000, Number(timeoutMs) || 90_000);
  while (Date.now() < deadline) {
    const backup = await loadLatestBackup(mappingId);
    if (isVerifiedBackup(backup) || isRestorableBackup(backup)) {
      return { ok: true, backup, code: "PULLED" };
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  return {
    ok: false,
    backup: null,
    code: "BACKUP_PULL_TIMEOUT",
    error: "Device did not upload FP template via OPERLOG in time",
  };
}
