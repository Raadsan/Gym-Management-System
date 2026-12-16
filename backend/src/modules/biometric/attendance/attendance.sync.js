import { prisma } from "../../../lib/prisma.js";
import { deviceConnection } from "../device.connection.js";
import { processDeviceEvent } from "./attendance.processor.js";
import {
  buildPollWatermark,
  selectRecordsForPoll,
  shouldBypassPollWatermark,
} from "./attendance.poll-cursor.js";

const running = new Map();

export function isSyncRunning(deviceId) {
  return deviceId ? running.has(deviceId) : running.size > 0;
}

export function syncDevice(deviceId, access) {
  const current = running.get(deviceId);
  if (current) return current;
  const job = runSync(deviceId, access).finally(() => {
    if (running.get(deviceId) === job) running.delete(deviceId);
  });
  running.set(deviceId, job);
  return job;
}

async function runSync(deviceId, access) {
  const device = await prisma.biometricDevice.findUnique({ where: { id: deviceId } });
  if (!device) {
    const err = new Error("Device not found");
    err.statusCode = 404;
    throw err;
  }
  if (access?.branchIds && !access.branchIds.includes(device.branchId)) {
    const err = new Error("You cannot synchronize this device");
    err.statusCode = 403;
    throw err;
  }
  if (device.status !== "ACTIVE") {
    const err = new Error("Inactive devices are not synchronized");
    err.statusCode = 400;
    throw err;
  }
  if (device.connectionMode !== "TCP" || !device.ipAddress) {
    const err = new Error("Only TCP devices with an IP address can be synchronized");
    err.statusCode = 400;
    throw err;
  }
  const summary = {
    deviceId: device.id,
    deviceName: device.name,
    retrieved: 0,
    processed: 0,
    duplicates: 0,
    allowed: 0,
    denied: 0,
    errors: 0,
    error: null,
    skippedHistorical: 0,
    downloadMs: 0,
    processMs: 0,
    lockHeldDuringProcess: false,
  };
  try {
    await prisma.biometricDevice.update({
      where: { id: device.id },
      data: { lastSyncStatus: "RUNNING", lastSyncError: null },
    });

    // Watermark from DB so crash/restart re-reads a small overlap; eventKey dedupes.
    const [memberLatest, staffLatest, trainerLatest, memberLogCount, staffLogCount, trainerLogCount] =
      await Promise.all([
        prisma.deviceAttendanceLog.findFirst({
          where: { deviceId: device.id },
          orderBy: { scannedAt: "desc" },
          select: { scannedAt: true },
        }),
        prisma.staffAuthorizationLog.findFirst({
          where: { deviceId: device.id },
          orderBy: { scannedAt: "desc" },
          select: { scannedAt: true },
        }),
        prisma.trainerAuthorizationLog.findFirst({
          where: { deviceId: device.id },
          orderBy: { scannedAt: "desc" },
          select: { scannedAt: true },
        }),
        prisma.deviceAttendanceLog.count({ where: { deviceId: device.id } }),
        prisma.staffAuthorizationLog.count({ where: { deviceId: device.id } }),
        prisma.trainerAuthorizationLog.count({ where: { deviceId: device.id } }),
      ]);
    const watermarkIso = buildPollWatermark(
      memberLatest,
      staffLatest,
      trainerLatest
    );
    // Count short-circuit: when RT already caught up, skip getAttendances (no RT pause).
    const storedCount = memberLogCount + staffLogCount + trainerLogCount;

    const downloadStarted = Date.now();
    // Exclusive lock covers ONLY the device read. RT resumes as soon as this returns.
    const download = await deviceConnection.fetchStoredAttendanceLogs(
      {
        ip: device.ipAddress,
        port: device.port,
        timeout: Number(process.env.ZK_DEVICE_TIMEOUT) || 10000,
        inport: Number(process.env.ZK_DEVICE_INPORT) || 4000,
      },
      { storedCount }
    );
    summary.downloadMs = Date.now() - downloadStarted;
    summary.retrieved = download.total;
    if (download.unchanged) summary.duplicates = download.total;

    const resetCheck = shouldBypassPollWatermark({
      deviceLogCount: download.deviceLogCount,
      storedCount,
      lastSyncRetrieved: device.lastSyncRetrieved,
    });
    const effectiveWatermark = resetCheck.bypass ? null : watermarkIso;
    const { candidates, skippedHistorical, cutoffIso } = selectRecordsForPoll(
      download.records,
      effectiveWatermark
    );
    summary.skippedHistorical = skippedHistorical;

    const duplicateReasons = new Map();
    const newRecords = [];
    let latest = null;
    const processStarted = Date.now();
    // Process outside the exclusive lock so RT stays subscribed during DB/auth/voice.
    summary.lockHeldDuringProcess = false;
    for (const record of candidates) {
      const recordTime = new Date(record.recordTime);
      if (!latest || recordTime > new Date(latest.recordTime)) latest = record;
      try {
        const result = await processDeviceEvent(device, record, { source: "poll" });
        if (result.duplicate) {
          summary.duplicates += 1;
          const reason = result.reason || "eventKey already stored";
          duplicateReasons.set(reason, (duplicateReasons.get(reason) ?? 0) + 1);
        } else {
          summary.processed += 1;
          if (result.decision === "ALLOWED") summary.allowed += 1;
          else summary.denied += 1;
          newRecords.push({
            deviceUserId: record.deviceUserId,
            userSn: record.userSn ?? null,
            recordTime: record.recordTime,
            kind:
              result.kind === "staff"
                ? "staff"
                : result.kind === "trainer"
                  ? "trainer"
                  : "member",
            outcome: result.outcome ?? result.decision,
          });
        }
      } catch (error) {
        summary.errors += 1;
        summary.error = error.message;
      }
    }
    summary.processMs = Date.now() - processStarted;

    console.info(
      "[attendance-sync]",
      JSON.stringify({
        deviceId: device.id,
        retrieved: summary.retrieved,
        candidates: candidates.length,
        skippedHistorical: summary.skippedHistorical,
        watermarkIso: effectiveWatermark,
        watermarkBypass: resetCheck.bypass ? resetCheck.reason : null,
        cutoffIso,
        deviceLogCount: download.deviceLogCount ?? null,
        unchanged: Boolean(download.unchanged),
        downloadMs: summary.downloadMs,
        processMs: summary.processMs,
        lockHeldDuringProcess: summary.lockHeldDuringProcess,
        latestRecordTime: latest?.recordTime ?? null,
        latestDeviceUserId: latest?.deviceUserId ?? null,
        newRecords,
        duplicateReasons: Object.fromEntries(duplicateReasons),
        processed: summary.processed,
        duplicates: summary.duplicates,
        errors: summary.errors,
      })
    );
    const succeeded = summary.errors === 0;
    await prisma.biometricDevice.update({
      where: { id: device.id },
      data: {
        lastSyncAt: new Date(),
        lastSuccessfulSyncAt: succeeded ? new Date() : undefined,
        lastSyncStatus: succeeded ? "SUCCESS" : "FAILED",
        lastSyncError: summary.error,
        lastSyncRetrieved: summary.retrieved,
        lastSyncProcessed: summary.processed,
        lastSyncDuplicates: summary.duplicates,
        lastSyncAllowed: summary.allowed,
        lastSyncDenied: summary.denied,
        connectionStatus: "ONLINE",
        lastSeenAt: new Date(),
      },
    });
    return summary;
  } catch (error) {
    summary.error = error.message;
    await prisma.biometricDevice.update({
      where: { id: device.id },
      data: {
        lastSyncAt: new Date(),
        lastSyncStatus: "FAILED",
        lastSyncError: error.message,
        connectionStatus: "OFFLINE",
      },
    }).catch(() => {});
    throw error;
  }
}

export async function syncAuthorizedDevices(access) {
  if (access?.branchIds) {
    const err = new Error("Only a super admin can synchronize every device");
    err.statusCode = 403;
    throw err;
  }
  const devices = await prisma.biometricDevice.findMany({
    where: { status: "ACTIVE", connectionMode: "TCP" },
    select: { id: true },
  });
  const results = [];
  for (const device of devices) {
    try {
      results.push(await syncDevice(device.id, access));
    } catch (error) {
      results.push({ deviceId: device.id, error: error.message, errors: 1, processed: 0, duplicates: 0 });
    }
  }
  return results;
}
