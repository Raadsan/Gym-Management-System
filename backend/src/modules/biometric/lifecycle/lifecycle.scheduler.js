import { prisma } from "../../../lib/prisma.js";
import {
  isBiometricLifecycleEnabled,
  isStrictLifecycleDryRun,
  lifecyclePollIntervalMs,
} from "./lifecycle.gates.js";
import { createLifecycleDevicePort } from "./lifecycle.device-port.js";
import { processDueLifecycleJobs } from "./lifecycle.jobs.js";
import { runAutomaticLifecycleEligibilityScan } from "./lifecycle.eligibility-scan.js";

let pollTimer = null;
let ticking = false;

async function runTick() {
  if (ticking) return;
  if (!isBiometricLifecycleEnabled()) return;
  // Strict dry-run never claims or mutates via the in-process poller.
  if (isStrictLifecycleDryRun()) {
    return;
  }
  ticking = true;
  try {
    // DB-driven discovery (no hardcoded member codes) before processing due jobs.
    try {
      const scan = await runAutomaticLifecycleEligibilityScan(prisma, {
        env: process.env,
      });
      if (!scan.skipped && (scan.expireEnqueued > 0 || scan.renewEnqueued > 0)) {
        console.info(
          "[biometric-lifecycle]",
          JSON.stringify({
            event: "eligibility_scan",
            expireCandidates: scan.expireCandidates,
            expireEnqueued: scan.expireEnqueued,
            renewCandidates: scan.renewCandidates,
            renewEnqueued: scan.renewEnqueued,
            pilotOnly: scan.pilotOnly,
          })
        );
      }
    } catch (scanError) {
      console.error(
        "[biometric-lifecycle] eligibility scan failed:",
        scanError instanceof Error ? scanError.message : scanError
      );
    }

    const outcome = await processDueLifecycleJobs(prisma, {
      devicePort: createLifecycleDevicePort(),
      env: process.env,
      limit: 20,
    });
    if (outcome.claimed > 0) {
      console.info(
        "[biometric-lifecycle]",
        JSON.stringify({
          event: "poll",
          claimed: outcome.claimed,
          results: outcome.results.map((r) => ({
            id: r.id,
            type: r.type,
            status: r.status,
          })),
        })
      );
    }
  } catch (error) {
    console.error(
      "[biometric-lifecycle] poll failed:",
      error instanceof Error ? error.message : error
    );
  } finally {
    ticking = false;
  }
}

/**
 * In-process poller. Safe with APPLY=false (dry-run only).
 * Starts when global ENABLED or pilot scope is active.
 * Strict dry-run: scheduler may start for observability but ticks never write.
 */
export function startBiometricLifecycleScheduler() {
  if (pollTimer) return true;
  if (!isBiometricLifecycleEnabled()) {
    console.info(
      "[biometric-lifecycle] Scheduler OFF (lifecycle disabled: global ENABLED!=true and pilot inactive)"
    );
    return false;
  }
  const ms = lifecyclePollIntervalMs();
  pollTimer = setInterval(() => void runTick(), ms);
  if (typeof pollTimer.unref === "function") pollTimer.unref();
  const strict = isStrictLifecycleDryRun();
  const globalOn =
    String(process.env.ZK_BIOMETRIC_LIFECYCLE_ENABLED || "").toLowerCase() === "true";
  const pilotOn =
    String(process.env.ZK_BIOMETRIC_LIFECYCLE_PILOT || "").toLowerCase() === "true";
  console.info(
    `[biometric-lifecycle] Scheduler started (poll ${ms}ms). ENABLED_GLOBAL=${globalOn} PILOT=${pilotOn} APPLY=${
      String(process.env.ZK_BIOMETRIC_LIFECYCLE_APPLY || "").toLowerCase() === "true"
    } STRICT_DRY_RUN=${strict}`
  );
  // Recover interrupted jobs + scan eligibility shortly after boot.
  void runTick();
  return true;
}

export function stopBiometricLifecycleScheduler() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

export function _resetLifecycleSchedulerForTests() {
  ticking = false;
}
