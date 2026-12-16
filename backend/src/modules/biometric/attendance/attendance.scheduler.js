import { prisma } from "../../../lib/prisma.js";
import { syncDevice } from "./attendance.sync.js";

let timer = null;
let ticking = false;

export function attendanceSyncConfig() {
  const enabledRaw =
    process.env.ZK_AUTO_SYNC_ENABLED ??
    process.env.BIOMETRIC_AUTO_SYNC_ENABLED ??
    process.env.ATTENDANCE_SYNC_ENABLED;
  const enabled = enabledRaw === "true";
  const requested = Number(
    process.env.ZK_AUTO_SYNC_INTERVAL_MS ??
      process.env.BIOMETRIC_AUTO_SYNC_INTERVAL_MS ??
      process.env.ATTENDANCE_SYNC_INTERVAL_MS
  );
  const intervalMs = Number.isFinite(requested) && requested >= 5000 ? requested : 5000;
  const retryRequested = Number(
    process.env.ZK_AUTO_SYNC_RETRY_MS ?? process.env.BIOMETRIC_AUTO_SYNC_RETRY_MS
  );
  const offlineRetryMs =
    Number.isFinite(retryRequested) && retryRequested >= intervalMs
      ? retryRequested
      : 30000;
  return {
    enabled,
    intervalMs,
    offlineRetryMs,
    timeZone: process.env.ATTENDANCE_TIMEZONE || "Africa/Mogadishu",
  };
}

/**
 * An OFFLINE device is skipped until the retry window passes, then one attempt runs.
 * This avoids a reconnect on every poll without giving up on the device.
 */
export function shouldSkipOfflineDevice(device, nowMs, offlineRetryMs) {
  if (device.connectionStatus !== "OFFLINE" || !device.lastSyncAt) return false;
  return nowMs - new Date(device.lastSyncAt).getTime() < offlineRetryMs;
}

export function startAttendanceSync() {
  const config = attendanceSyncConfig();
  if (!config.enabled || timer) return config;
  timer = setInterval(() => {
    void runAttendanceSyncTick();
  }, config.intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  console.log(
    `Automatic attendance sync started (every ${config.intervalMs}ms, offline retry ${config.offlineRetryMs}ms)`
  );
  return config;
}

export function stopAttendanceSync() {
  if (timer) clearInterval(timer);
  timer = null;
}

async function runAttendanceSyncTick() {
  if (ticking) return;
  ticking = true;
  const { offlineRetryMs } = attendanceSyncConfig();
  try {
    const devices = await prisma.biometricDevice.findMany({
      where: { status: "ACTIVE", connectionMode: "TCP", ipAddress: { not: null } },
      select: { id: true, connectionStatus: true, lastSyncAt: true },
    });
    const now = Date.now();
    for (const device of devices) {
      if (shouldSkipOfflineDevice(device, now, offlineRetryMs)) continue;
      try {
        await syncDevice(device.id, { isAdmin: true, branchIds: null, userId: null });
      } catch (error) {
        console.error(`Attendance sync failed for ${device.id}: ${error.message}`);
      }
    }
  } catch (error) {
    console.error(`Attendance sync tick failed: ${error.message}`);
  } finally {
    ticking = false;
  }
}
