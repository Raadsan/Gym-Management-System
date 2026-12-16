import { calendarDate } from "../biometric/attendance/attendance.helpers.js";
import { isMemberDeviceSyncEnabled } from "../biometric/device-authorization/device-authorization.gates.js";
import { runMembershipExpiryDeviceSync } from "./membershipService.js";

const TIME_ZONE = process.env.ATTENDANCE_TIMEZONE || "Africa/Mogadishu";

let pollTimer = null;
let wakeTimer = null;
let ticking = false;
let lastRunDate = null;

/** Injectable for unit tests (defaults to production sync). */
let syncRunner = runMembershipExpiryDeviceSync;

/**
 * Milliseconds until the next 00:00:00 in Africa/Mogadishu (or ATTENDANCE_TIMEZONE).
 */
export function msUntilNextMidnight(now = new Date(), timeZone = TIME_ZONE) {
  const today = calendarDate(now, timeZone);
  let cursor = now.getTime();
  const limit = cursor + 26 * 60 * 60 * 1000;
  while (cursor < limit) {
    cursor += 15 * 60 * 1000;
    if (calendarDate(new Date(cursor), timeZone) !== today) break;
  }
  let low = cursor - 15 * 60 * 1000;
  let high = cursor;
  while (high - low > 250) {
    const mid = Math.floor((low + high) / 2);
    if (calendarDate(new Date(mid), timeZone) === today) low = mid;
    else high = mid;
  }
  const wait = high - now.getTime();
  return wait > 1000 ? wait : wait + 24 * 60 * 60 * 1000;
}

function mogadishuHourMinute(now = new Date(), timeZone = TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return { hour, minute };
}

/** True during 00:00 in the gym timezone. */
export function isMidnightWindow(now = new Date(), timeZone = TIME_ZONE) {
  const { hour, minute } = mogadishuHourMinute(now, timeZone);
  return hour === 0 && minute === 0;
}

/**
 * Pure tick decision (Africa/Mogadishu calendar day).
 *
 * - force=true: boot / missed-run catch-up (any hour)
 * - force=false: only inside midnight minute
 * - Same calendar day never runs twice (idempotent scheduler day gate)
 * - Concurrent workers: ticking=true → skip
 */
export function decideExpirySyncTick({
  force = false,
  lastRunDate: priorRunDate = null,
  now = new Date(),
  timeZone = TIME_ZONE,
  inProgress = false,
} = {}) {
  const today = calendarDate(now, timeZone);
  if (inProgress) {
    return { run: false, reason: "IN_PROGRESS", calendarDate: today };
  }
  if (priorRunDate === today) {
    return { run: false, reason: "ALREADY_RAN_TODAY", calendarDate: today };
  }
  if (!force && !isMidnightWindow(now, timeZone)) {
    return {
      run: false,
      reason: "OUTSIDE_MIDNIGHT_WINDOW",
      calendarDate: today,
    };
  }
  return {
    run: true,
    reason: force ? "CATCH_UP" : "MIDNIGHT",
    calendarDate: today,
  };
}

/**
 * Run expiry status sync + device auth sync + lifecycle enqueue (gated).
 * Catch-up uses the same path as midnight: all overdue rows (expiryDate < startOfToday),
 * never future-dated; enqueue respects ENABLED/APPLY/idempotency/APPLY_HOLD.
 *
 * @param {{ force?: boolean, reason?: string, now?: Date }} [options]
 */
export async function runExpirySyncTick(options = {}) {
  const force = options.force === true;
  const now = options.now instanceof Date ? options.now : new Date();
  const decision = decideExpirySyncTick({
    force,
    lastRunDate,
    now,
    timeZone: TIME_ZONE,
    inProgress: ticking,
  });

  if (!decision.run) {
    return { skipped: true, ...decision, result: null };
  }

  ticking = true;
  try {
    lastRunDate = decision.calendarDate;
    const result = await syncRunner(now);
    console.info(
      "[membership-expiry]",
      JSON.stringify({
        event: "expiry_sync_tick",
        tickReason: options.reason || decision.reason,
        calendarDate: decision.calendarDate,
        timezone: TIME_ZONE,
        expiredTransitions: result?.statusSync?.expiredCount ?? null,
        lifecycleExpireJobs: result?.lifecycleEnqueue?.enqueued?.length ?? 0,
        lifecycleSkipped: Boolean(result?.lifecycleEnqueue?.skipped),
      })
    );
    return {
      skipped: false,
      reason: options.reason || decision.reason,
      calendarDate: decision.calendarDate,
      result,
    };
  } catch (error) {
    console.error(
      "[membership-expiry] Expiry sync failed:",
      error instanceof Error ? error.message : error
    );
    lastRunDate = null;
    throw error;
  } finally {
    ticking = false;
  }
}

async function runTick(force = false) {
  try {
    return await runExpirySyncTick({
      force,
      reason: force ? "CATCH_UP" : "MIDNIGHT",
    });
  } catch {
    return { skipped: false, reason: "FAILED", calendarDate: null, result: null };
  }
}

function armMidnightWake() {
  if (wakeTimer) clearTimeout(wakeTimer);
  const wait = msUntilNextMidnight(new Date(), TIME_ZONE);
  console.info(
    `[membership-expiry] Next 00:00 ${TIME_ZONE} in ${Math.round(wait / 1000)}s`
  );
  wakeTimer = setTimeout(() => {
    void runTick(true).finally(() => {
      armMidnightWake();
    });
  }, wait);
  if (typeof wakeTimer.unref === "function") wakeTimer.unref();
}

/**
 * Runs membership expiry + member device disable at 00:00 Africa/Mogadishu,
 * plus a one-shot boot catch-up for missed midnights.
 * Poll backup every 30s; primary wake via timeout to next midnight.
 *
 * Catch-up safety: uses identical sync/enqueue path. With lifecycle APPLY=false
 * (or ENABLED=false) no hardware delete runs — prevents uncontrolled mass deletion.
 */
export function startMembershipExpirySync() {
  if (pollTimer || wakeTimer) return true;
  if (!isMemberDeviceSyncEnabled()) {
    console.info(
      "[membership-expiry] Member device sync is OFF (ZK_MEMBER_DEVICE_SYNC_ENABLED=false)"
    );
    return false;
  }

  pollTimer = setInterval(() => void runTick(false), 30_000);
  if (typeof pollTimer.unref === "function") pollTimer.unref();
  armMidnightWake();

  // Boot catch-up: process all overdue memberships if midnight was missed.
  void runExpirySyncTick({ force: true, reason: "boot_catchup" }).catch(
    (error) => {
      console.error(
        "[membership-expiry] Boot catch-up failed:",
        error instanceof Error ? error.message : error
      );
    }
  );

  console.info(
    `[membership-expiry] Scheduler started (00:00 ${TIME_ZONE} + boot catch-up). Note: SSR_EnableUser does not block local fingerprint match on K40 Pro FW 8.0.4.3.`
  );
  return true;
}

export function stopMembershipExpirySync() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (wakeTimer) {
    clearTimeout(wakeTimer);
    wakeTimer = null;
  }
}

/** Test helper */
export function _resetMembershipExpirySchedulerForTests() {
  lastRunDate = null;
  ticking = false;
  syncRunner = runMembershipExpiryDeviceSync;
}

/** Test helper — inject sync implementation */
export function _setExpirySyncRunnerForTests(fn) {
  syncRunner = typeof fn === "function" ? fn : runMembershipExpiryDeviceSync;
}

/** Test helper */
export function _getLastRunDateForTests() {
  return lastRunDate;
}

/** Test helper — simulate concurrent tick in progress */
export function _setTickingForTests(value) {
  ticking = Boolean(value);
}
