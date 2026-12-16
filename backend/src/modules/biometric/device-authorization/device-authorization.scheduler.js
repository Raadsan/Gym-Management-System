import { prisma } from "../../../lib/prisma.js";
import {
  deviceAuthSchedulerIntervalMs,
  isDeviceAuthSchedulerEnabled,
} from "./device-authorization.gates.js";
import { reconcileDeviceAuthorization } from "./device-authorization.service.js";

let timer = null;
let ticking = false;

export function startDeviceAuthorizationSync() {
  if (!isDeviceAuthSchedulerEnabled()) {
    console.info(
      "[device-auth] Scheduled reconciliation is OFF (set ZK_DEVICE_AUTH_SYNC_ENABLED=true and ZK_DEVICE_AUTH_SYNC_APPLY=true after separate approval)"
    );
    return false;
  }
  if (timer) return true;
  const intervalMs = deviceAuthSchedulerIntervalMs();
  timer = setInterval(() => {
    void runDeviceAuthorizationTick();
  }, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  console.info(
    `[device-auth] Scheduled reconciliation started (every ${intervalMs}ms)`
  );
  return true;
}

export function stopDeviceAuthorizationSync() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

async function runDeviceAuthorizationTick() {
  if (ticking) return;
  if (!isDeviceAuthSchedulerEnabled()) return;
  ticking = true;
  try {
    const devices = await prisma.biometricDevice.findMany({
      where: { status: "ACTIVE", connectionMode: "TCP" },
      select: { id: true, name: true },
    });
    for (const device of devices) {
      try {
        const result = await reconcileDeviceAuthorization(device.id, null, {
          apply: true,
        });
        console.info(
          "[device-auth]",
          JSON.stringify({
            event: "scheduled_reconcile",
            deviceId: device.id,
            summary: result.summary,
          })
        );
      } catch (error) {
        console.error(
          `[device-auth] Scheduled reconcile failed for ${device.id}:`,
          error instanceof Error ? error.message : error
        );
      }
    }
  } finally {
    ticking = false;
  }
}
