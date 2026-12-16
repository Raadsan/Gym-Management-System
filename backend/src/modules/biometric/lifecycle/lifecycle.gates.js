/**
 * Hardware APPLY is OFF unless both flags are explicitly true.
 * Lifecycle can still enqueue jobs and dry-run when only ENABLED=true.
 *
 * Production-only hardware rule: staging profile / staging smoke / staging DB
 * must never enable APPLY or live device COM for lifecycle.
 */
export function isStagingHardwareForbidden(env = process.env) {
  if (String(env.ZK_STAGING_HARDWARE_FORBIDDEN || "").toLowerCase() === "true") {
    return true;
  }
  if (String(env.GYM_ENV_PROFILE || "").toLowerCase() === "staging") {
    return true;
  }
  if (String(env.STAGING_SMOKE_ENABLED || "").toLowerCase() === "true") {
    return true;
  }
  try {
    const raw = env.DATABASE_URL;
    if (!raw) return false;
    const db = new URL(raw).pathname.replace(/^\//, "").split("?")[0].toLowerCase();
    return db === "gym_staging" || db === "gym_staging_v2" || db.startsWith("gym_staging_");
  } catch {
    return false;
  }
}

export function assertStagingHardwareForbidden(env = process.env) {
  if (!isStagingHardwareForbidden(env)) return;
  const err = new Error(
    "Staging hardware access is forbidden: physical K40 is production-only"
  );
  err.code = "STAGING_HARDWARE_FORBIDDEN";
  err.statusCode = 503;
  throw err;
}

/**
 * Lifecycle enqueue/process gate.
 * True when global ZK_BIOMETRIC_LIFECYCLE_ENABLED=true, OR when Phase 8M
 * pilot is active with a non-empty member-code allowlist (scoped enable —
 * does not require global enablement).
 */
export function isBiometricLifecycleEnabled(env = process.env) {
  if (String(env.ZK_BIOMETRIC_LIFECYCLE_ENABLED || "").toLowerCase() === "true") {
    return true;
  }
  // Lazy import avoided: keep gates light — inline pilot check.
  const pilot =
    String(env.ZK_BIOMETRIC_LIFECYCLE_PILOT || "").toLowerCase() === "true";
  if (!pilot) return false;
  const codes = String(env.ZK_LIFECYCLE_PILOT_MEMBER_CODES || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return codes.length > 0;
}

/**
 * When false (default), device delete/restore are never invoked — dry-run only.
 * Staging is always fail-closed for APPLY regardless of env flags.
 */
/**
 * Strict no-write dry-run (ZK_BIOMETRIC_LIFECYCLE_STRICT_DRY_RUN=true).
 * Imported lazily-free here to keep gates dependency-light — duplicated check.
 */
export function isStrictLifecycleDryRun(env = process.env) {
  return String(env.ZK_BIOMETRIC_LIFECYCLE_STRICT_DRY_RUN || "").toLowerCase() === "true";
}

export function isBiometricLifecycleApplyEnabled(env = process.env) {
  if (isStagingHardwareForbidden(env)) return false;
  // Fail closed: strict dry-run never allows APPLY/hardware.
  if (isStrictLifecycleDryRun(env)) return false;
  if (!isBiometricLifecycleEnabled(env)) return false;
  return String(env.ZK_BIOMETRIC_LIFECYCLE_APPLY || "").toLowerCase() === "true";
}

export function lifecyclePollIntervalMs(env = process.env) {
  const n = Number(env.ZK_BIOMETRIC_LIFECYCLE_POLL_MS || 15_000);
  return Number.isFinite(n) && n >= 5_000 ? n : 15_000;
}
