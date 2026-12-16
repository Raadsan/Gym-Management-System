/**
 * Device enable/disable is NOT an authorization mechanism on this K40 Pro.
 * Physical PoC (FW 8.0.4.3-20230515): SSR_EnableUser(false) still allowed local
 * "Thank You" / fingerprint acceptance. Backend processDeviceEvent is the source of truth.
 *
 * Bulk device reconcile apply stays OFF unless an explicit lab FORCE flag is set.
 * Member expiry/renewal sync is separate (see isMemberDeviceSyncEnabled).
 */
export function isDeviceAuthApplyEnabled() {
  const force =
    String(process.env.ZK_DEVICE_AUTH_SYNC_APPLY_FORCE || "").toLowerCase() === "true";
  if (!force) return false;
  return String(process.env.ZK_DEVICE_AUTH_SYNC_APPLY || "").toLowerCase() === "true";
}

export function isDeviceAuthSchedulerEnabled() {
  return (
    String(process.env.ZK_DEVICE_AUTH_SYNC_ENABLED || "").toLowerCase() === "true" &&
    isDeviceAuthApplyEnabled()
  );
}

export function deviceAuthSchedulerIntervalMs() {
  const n = Number(process.env.ZK_DEVICE_AUTH_SYNC_INTERVAL_MS || 300000);
  return Number.isFinite(n) && n >= 60000 ? n : 300000;
}

/**
 * Targeted MEMBER mapping sync after expiry cron / successful renewal.
 * Does not enable bulk device reconcile. Does not touch staff users.
 * Default ON when unset. Set ZK_MEMBER_DEVICE_SYNC_ENABLED=false to pause.
 */
export function isMemberDeviceSyncEnabled() {
  const raw = process.env.ZK_MEMBER_DEVICE_SYNC_ENABLED;
  if (raw === undefined || raw === "") return true;
  return String(raw).toLowerCase() === "true";
}
