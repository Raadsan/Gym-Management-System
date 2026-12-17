/**
 * Production enroll via ADMS ENROLL_FP (no Windows COM / 32-bit SDK).
 * Device must be online (recent /iclock poll) and connectionMode ADMS.
 */
import fs from "node:fs";
import { prisma } from "../../../lib/prisma.js";
import {
  admsOnlineWindowMs,
  buildEnrollFpCommand,
  buildUpdateUserCommand,
  enqueueAdmsBatch,
  waitForAdmsCommand,
} from "../adms/adms.commands.js";
import { httpError } from "./enrollment.runtime.js";

function isRecentlySeen(device, env = process.env) {
  const seen = device?.lastSeenAt ? new Date(device.lastSeenAt).getTime() : 0;
  if (!seen) return false;
  return Date.now() - seen <= admsOnlineWindowMs(env);
}

function enrollTimeoutSeconds(env = process.env) {
  const n = Number(env.ZK_ENROLL_TIMEOUT_SECONDS);
  return Number.isFinite(n) && n >= 30 ? n : 120;
}

function throwIfCancelled(cancelPath) {
  if (cancelPath && fs.existsSync(cancelPath)) {
    throw httpError("Enrollment cancelled", 400);
  }
}

/**
 * Wait for one ADMS cmd ACK, checking cancel file between short polls.
 */
async function waitCmdWithCancel(cmdId, timeoutMs, cancelPath) {
  const { prisma } = await import("../../../lib/prisma.js");
  const deadline = Date.now() + Math.max(5_000, timeoutMs);
  let lastError = null;
  while (Date.now() < deadline) {
    throwIfCancelled(cancelPath);
    // Succeed if ACK already landed (body parse race / late callback).
    const row = await prisma.admsDeviceCommand.findUnique({
      where: { cmdId: String(cmdId) },
    });
    if (row?.status === "ACKED") return;
    if (row?.status === "FAILED") {
      throw httpError(row.errorMessage || "ADMS command failed on device", 502);
    }
    const slice = Math.min(8_000, Math.max(1_000, deadline - Date.now()));
    try {
      await waitForAdmsCommand(cmdId, slice);
      return;
    } catch (error) {
      lastError = error;
      if (error.code !== "ADMS_CMD_TIMEOUT") {
        throw httpError(error.message || "ADMS command failed", 502);
      }
    }
  }
  const finalRow = await prisma.admsDeviceCommand.findUnique({
    where: { cmdId: String(cmdId) },
  });
  if (finalRow?.status === "ACKED") return;
  throw httpError(
    lastError?.message ||
      "ADMS enrollment timed out. If the finger was saved on the device, link the member PIN in Member Biometric or retry enroll.",
    504
  );
}

/**
 * @param {object} opts
 * @param {object} [opts.member] member row (legacy) — uses fullName / memberCode
 * @param {object} [opts.person] generic person { fullName, code } (trainer/staff/member)
 * @param {'member'|'trainer'|'staff'|'none'} [opts.backupKind] OPERLOG backup pull target
 */
export async function enrollFingerprintViaAdms({
  device,
  member,
  person,
  deviceUserId,
  fingerIndex = 0,
  session,
  onProgress,
  backupKind = "member",
  env = process.env,
} = {}) {
  const sn = String(device?.serialNumber || "").trim();
  if (!sn) {
    throw httpError("Device serial number is required for ADMS enrollment", 400);
  }
  if (!isRecentlySeen(device, env)) {
    throw httpError(
      "Fingerprint device is not online via ADMS. Check Cloud Server settings and wait for the device to connect.",
      503
    );
  }

  const pin = String(deviceUserId);
  const who = person || member || {};
  const name =
    String(who.fullName || "")
      .replace(/[\r\n\t]/g, " ")
      .trim() ||
    who.code ||
    who.memberCode ||
    who.trainerCode ||
    who.username ||
    "USER";

  if (typeof onProgress === "function") onProgress("waiting_for_finger");
  if (session) {
    session.state = "waiting_for_finger";
    session.message =
      "Place the finger on the K40 scanner now (remote ADMS enroll).";
    session.deviceUserId = pin;
  }

  const { batchId, commands } = await enqueueAdmsBatch({
    sn,
    bodies: [
      buildUpdateUserCommand({ pin, name }),
      buildEnrollFpCommand({
        pin,
        fingerIndex,
        retry: 3,
        overwrite: 1,
      }),
    ],
    deviceId: device.id,
    purposes: ["ENROLL_USER", "ENROLL_FP"],
  });

  const userCmd = commands[0];
  const enrollCmd = commands[1];
  const cancelPath = session?.cancelFile;

  await waitCmdWithCancel(userCmd.cmdId, 60_000, cancelPath);
  await waitCmdWithCancel(
    enrollCmd.cmdId,
    enrollTimeoutSeconds(env) * 1000,
    cancelPath
  );

  // Member: mapping usually already exists — pull OPERLOG backup now.
  // Trainer/staff: mapping is saved after this returns; services pull backup then.
  let backupId = null;
  if (backupKind === "member") {
    try {
      const mapping = await prisma.memberBiometric.findFirst({
        where: {
          deviceId: device.id,
          deviceUserId: pin,
          enrollmentStatus: { not: "NOT_ENROLLED" },
        },
      });
      if (mapping) {
        const { ensureAdmsFpBackupForMapping } = await import(
          "../adms/adms.ensure-fp-backup.js"
        );
        const pulled = await ensureAdmsFpBackupForMapping({
          device,
          mapping,
          kind: "member",
          env,
          timeoutMs: 90_000,
          forceCheck: true,
        });
        backupId = pulled.backup?.id || null;
      }
    } catch (error) {
      console.warn(
        "[adms-enroll] FP backup pull failed:",
        error instanceof Error ? error.message : error
      );
    }
  }

  return {
    ok: true,
    deviceUserId: pin,
    fingerIndex: Number(fingerIndex),
    templateLength: 1,
    batchId,
    mode: "ADMS",
    backupId,
  };
}

export function shouldUseAdmsEnrollment(device, env = process.env) {
  const flag = String(env.ZK_ADMS_ENROLL_ENABLED || "true").toLowerCase();
  if (flag === "false" || flag === "0" || flag === "off") return false;
  return String(device?.connectionMode || "").toUpperCase() === "ADMS";
}
