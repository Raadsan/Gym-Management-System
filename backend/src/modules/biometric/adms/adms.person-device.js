/**
 * ADMS helpers for trainer/staff: delete FP (keep USERINFO) + disable Grp=0,
 * and restore FP + enable Grp=1. No Windows COM / 32-bit SDK.
 */
import {
  admsCommandTimeoutMs,
  admsOnlineWindowMs,
  buildDeleteAllFingersCommand,
  buildDeleteFingerCommand,
  buildUpdateFingerCommand,
  buildUpdateUserCommand,
  enqueueAdmsBatch,
  waitForAdmsBatch,
} from "./adms.commands.js";

function isRecentlySeen(device, env = process.env) {
  const seen = device?.lastSeenAt ? new Date(device.lastSeenAt).getTime() : 0;
  if (!seen) return false;
  return Date.now() - seen <= admsOnlineWindowMs(env);
}

function displayName(name, fallback = "USER") {
  return (
    String(name || "")
      .replace(/[\r\n\t]/g, " ")
      .trim()
      .slice(0, 24) || fallback
  );
}

/**
 * Delete fingerprints for PIN and disable user (Grp=0). Keeps USERINFO/Name.
 */
export async function admsDisablePersonFingerprint({
  device,
  pin,
  name,
  env = process.env,
} = {}) {
  const sn = String(device?.serialNumber || "").trim();
  const deviceUserId = String(pin || "").trim();
  if (!sn || !deviceUserId) {
    return { ok: false, code: "MISSING_TARGET", error: "serial/pin required" };
  }
  if (!isRecentlySeen(device, env)) {
    return { ok: false, code: "DEVICE_OFFLINE", error: "ADMS device not seen recently" };
  }

  const slots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const bodies = [
    buildDeleteAllFingersCommand({ pin: deviceUserId }),
    ...slots.map((fingerIndex) =>
      buildDeleteFingerCommand({ pin: deviceUserId, fingerIndex })
    ),
    buildUpdateUserCommand({
      pin: deviceUserId,
      name: displayName(name),
      grp: 0,
    }),
  ];
  const purposes = [
    "DELETE_FP_ALL",
    ...slots.map(() => "DELETE_FP"),
    "DISABLE_USER",
  ];

  const { batchId } = await enqueueAdmsBatch({
    sn,
    bodies,
    deviceId: device.id || null,
    purposes,
  });
  const timeoutMs = admsCommandTimeoutMs(env) * Math.max(1, bodies.length);
  const wait = await waitForAdmsBatch(batchId, timeoutMs, {
    tolerateReturnCodes: ["-1", "-10", "1"],
    requirePurposes: ["DISABLE_USER"],
  });
  if (!wait.ok) {
    return {
      ok: false,
      code: wait.code || "ADMS_DISABLE_FAILED",
      error: wait.error || "ADMS disable failed",
      batchId,
    };
  }
  return {
    ok: true,
    applied: true,
    batchId,
    deletedIndexes: slots,
    message: "ADMS_PERSON_FP_DISABLED",
  };
}

/**
 * Restore fingerprint templates and enable user (Grp=1).
 * @param {{ device, pin, name, fingers: Array<{fingerIndex, template, flag?}> }} opts
 */
export async function admsRestorePersonFingerprint({
  device,
  pin,
  name,
  fingers = [],
  env = process.env,
} = {}) {
  const sn = String(device?.serialNumber || "").trim();
  const deviceUserId = String(pin || "").trim();
  if (!sn || !deviceUserId) {
    return { ok: false, code: "MISSING_TARGET", error: "serial/pin required" };
  }
  if (!isRecentlySeen(device, env)) {
    return { ok: false, code: "DEVICE_OFFLINE", error: "ADMS device not seen recently" };
  }
  const list = (fingers || []).filter((f) => f?.template);
  if (!list.length) {
    return { ok: false, code: "NO_TEMPLATES", error: "No fingerprint templates to restore" };
  }

  const bodies = [
    buildUpdateUserCommand({
      pin: deviceUserId,
      name: displayName(name),
      grp: 1,
    }),
  ];
  const purposes = ["RESTORE_USER"];
  for (const f of list) {
    bodies.push(
      buildUpdateFingerCommand({
        pin: deviceUserId,
        fingerIndex: f.fingerIndex,
        template: f.template,
        valid: f.flag ?? 1,
      })
    );
    purposes.push("RESTORE_FP");
  }

  const { batchId } = await enqueueAdmsBatch({
    sn,
    bodies,
    deviceId: device.id || null,
    purposes,
  });
  const timeoutMs = admsCommandTimeoutMs(env) * Math.max(1, bodies.length);
  const wait = await waitForAdmsBatch(batchId, timeoutMs);
  if (!wait.ok) {
    return {
      ok: false,
      code: wait.code || "ADMS_RESTORE_FAILED",
      error: wait.error || "ADMS restore failed",
      batchId,
    };
  }
  return {
    ok: true,
    applied: true,
    batchId,
    fingerIndexes: list.map((f) => Number(f.fingerIndex)),
    message: "ADMS_PERSON_FP_RESTORED",
  };
}

export function shouldUseAdmsPersonDevice(device, env = process.env) {
  const flag = String(env.ZK_ADMS_ENROLL_ENABLED || "true").toLowerCase();
  if (flag === "false" || flag === "0" || flag === "off") return false;
  return String(device?.connectionMode || "").toUpperCase() === "ADMS";
}
