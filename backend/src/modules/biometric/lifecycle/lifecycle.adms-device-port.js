/**
 * ADMS-backed lifecycle device port (same contract as COM port).
 * Delete/restore via PUSH command queue; probe uses presence cache + template state.
 */
import { checksumTemplate } from "../biometric-poc/biometric-poc.crypto.js";
import {
  admsCommandTimeoutMs,
  admsOnlineWindowMs,
  buildDeleteAllFingersCommand,
  buildDeleteFingerCommand,
  buildDeleteUserCommand,
  buildUpdateFingerCommand,
  buildUpdateUserCommand,
  enqueueAdmsBatch,
  waitForAdmsBatch,
} from "../adms/adms.commands.js";
import {
  assertLifecycleHardwareTargetAllowed,
  assertProductionApplyNotOnHold,
  assertVerifiedBackupForHardware,
  resolveLifecycleHwAllowlist,
} from "./lifecycle.hardware-allowlist.js";
import {
  isBiometricLifecycleApplyEnabled,
  isStrictLifecycleDryRun,
} from "./lifecycle.gates.js";
import { isVerifiedBackup } from "./lifecycle.orchestration.js";

/** @type {Map<string, { fingers: Set<number>, hashes: Map<number, string> }>} */
const presenceCache = new Map();

function presenceKey(sn, pin) {
  return `${String(sn || "").trim()}::${String(pin || "").trim()}`;
}

function getPresence(sn, pin) {
  return presenceCache.get(presenceKey(sn, pin)) || null;
}

function setPresence(sn, pin, fingerIndexes, hashByFinger = null) {
  const key = presenceKey(sn, pin);
  const fingers = new Set((fingerIndexes || []).map(Number));
  const hashes = new Map();
  if (hashByFinger instanceof Map) {
    for (const [fi, sha] of hashByFinger) hashes.set(Number(fi), String(sha));
  }
  presenceCache.set(key, { fingers, hashes });
}

function clearFingersFromPresence(sn, pin, fingerIndexes) {
  const cur = getPresence(sn, pin);
  if (!cur) {
    setPresence(sn, pin, []);
    return;
  }
  for (const fi of fingerIndexes || []) {
    cur.fingers.delete(Number(fi));
    cur.hashes.delete(Number(fi));
  }
}

function denyResult(code, message, extra = {}) {
  return {
    ok: false,
    dryRun: false,
    applied: false,
    deviceOnline: false,
    presentIndexes: [],
    readback: [],
    verifyOk: false,
    error: message,
    code,
    ...extra,
  };
}

function targetFromArgs(args = {}) {
  return {
    ip: args.device?.ipAddress || args.ipAddress || args.ip || "",
    serial: args.device?.serialNumber || args.serialNumber || args.serial,
    port: args.device?.port ?? args.port ?? 4370,
    deviceId: args.device?.id || args.deviceId || null,
    memberId: args.mapping?.memberId || args.memberId || null,
    mappingId: args.mapping?.id || args.mappingId || args.memberBiometricId || null,
    deviceUserId: args.deviceUserId,
    memberCode: args.mapping?.memberCode || args.memberCode,
    fingerIndexes:
      args.fingerIndexes ||
      (args.fingers || []).map((f) => Number(f.fingerIndex)) ||
      (args.fingerIndex != null ? [Number(args.fingerIndex)] : []),
    connectionMode: "ADMS",
  };
}

function isDeviceOnline(device, env) {
  const seen = device?.lastSeenAt ? new Date(device.lastSeenAt).getTime() : 0;
  if (!seen) return false;
  return Date.now() - seen <= admsOnlineWindowMs(env);
}

function resolvePresentIndexes(args, fingerIndexes) {
  const sn = String(args.device?.serialNumber || "").trim();
  const pin = String(args.deviceUserId || "").trim();
  const cached = getPresence(sn, pin);
  if (cached) {
    return [...cached.fingers].filter((i) =>
      fingerIndexes.length ? fingerIndexes.includes(i) : true
    );
  }
  const state = String(args.mapping?.deviceTemplateState || args.deviceTemplateState || "")
    .trim()
    .toUpperCase();
  if (state === "REMOVED") return [];
  if (state === "ON_DEVICE") return [...fingerIndexes];
  // UNKNOWN / missing: assume present so expire-delete still runs (fail closed on verify).
  return [...fingerIndexes];
}

/**
 * @param {object} [opts]
 */
export function createAdmsLifecycleDevicePort({
  env = process.env,
  allowlist = resolveLifecycleHwAllowlist(env),
  timeoutMs = admsCommandTimeoutMs(env),
} = {}) {
  async function guarded(args, fingerIndexes, run) {
    if (isStrictLifecycleDryRun(env)) {
      return denyResult(
        "STRICT_DRY_RUN_HARDWARE_FORBIDDEN",
        "Strict dry-run forbids hardware operation"
      );
    }
    try {
      assertLifecycleHardwareTargetAllowed(
        { ...targetFromArgs(args), fingerIndexes },
        allowlist
      );
      assertProductionApplyNotOnHold(targetFromArgs(args), env);
    } catch (error) {
      return denyResult(error.code || "HW_ALLOWLIST", error.message, {
        detail: error.detail || null,
      });
    }

    const sn = String(args.device?.serialNumber || "").trim();
    if (!sn) {
      return denyResult("HW_MISSING_SERIAL", "Device serial is required for ADMS lifecycle");
    }

    const online = isDeviceOnline(args.device, env);
    if (!online) {
      return denyResult("DEVICE_OFFLINE", "ADMS device not seen recently", {
        deviceOnline: false,
        code: "DEVICE_OFFLINE",
      });
    }

    return run({ sn });
  }

  return {
    allowlist,
    mode: "ADMS",

    async probeTemplates(args = {}) {
      const fingerIndexes = (args.fingerIndexes || []).map(Number);
      return guarded(args, fingerIndexes, async ({ sn }) => {
        const presentIndexes = resolvePresentIndexes(args, fingerIndexes);
        const pin = String(args.deviceUserId || "").trim();
        const cached = getPresence(sn, pin);
        const readback = fingerIndexes.map((fingerIndex) => {
          const present = presentIndexes.includes(Number(fingerIndex));
          const sha = cached?.hashes?.get(Number(fingerIndex)) || null;
          return {
            fingerIndex: Number(fingerIndex),
            present,
            plaintextSha256: present ? sha : null,
          };
        });
        return {
          ok: true,
          dryRun: false,
          applied: false,
          deviceOnline: true,
          userFound: presentIndexes.length > 0 || Boolean(cached),
          presentIndexes,
          readback,
          deviceUserId: String(args.deviceUserId),
          fingerIndexes,
          message: cached ? "ADMS_PROBE_CACHE" : "ADMS_PROBE_STATE_ASSUMED",
        };
      });
    },

    async deleteFingers(args = {}) {
      if (isStrictLifecycleDryRun(env)) {
        return denyResult(
          "STRICT_DRY_RUN_HARDWARE_FORBIDDEN",
          "Strict dry-run forbids hardware operation"
        );
      }
      const fingerIndexes = (args.fingerIndexes || []).map(Number);
      const allowUnbacked = Boolean(args.allowUnbackedDelete);
      if (!allowUnbacked) {
        try {
          assertVerifiedBackupForHardware(args.backup);
          if (!isVerifiedBackup(args.backup)) {
            throw Object.assign(new Error("Backup not verified"), {
              code: "HW_UNVERIFIED_BACKUP",
            });
          }
        } catch (error) {
          return denyResult(error.code || "HW_UNVERIFIED_BACKUP", error.message);
        }
      }

      return guarded(args, fingerIndexes.length ? fingerIndexes : [0], async ({ sn }) => {
        const pin = String(args.deviceUserId);
        // Never delete USERINFO here unless explicitly requested.
        // Default expire path: delete/invalidate fingerprints + Grp=0 (keep Name/PIN).
        const slots = [
          ...new Set(
            (fingerIndexes.length ? fingerIndexes : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).map(
              Number
            )
          ),
        ];
        const disableUser =
          args.disableUserOnDevice !== false && !args.deleteEntireUser;
        const displayName =
          String(
            args.userName ||
              args.mapping?.fullName ||
              args.mapping?.memberCode ||
              "MEM"
          )
            .replace(/[\r\n\t]/g, " ")
            .trim() || "MEM";

        let bodies;
        let purposes;
        if (args.deleteEntireUser) {
          bodies = [buildDeleteUserCommand({ pin })];
          purposes = ["DELETE_USER"];
        } else {
          // Keep USERINFO. Delete FP templates, then disable access (Grp=0).
          // K40 often ACKs missing-FID deletes with -1/-10 — those are tolerated.
          bodies = [
            buildDeleteAllFingersCommand({ pin }),
            ...slots.map((fingerIndex) =>
              buildDeleteFingerCommand({ pin, fingerIndex })
            ),
          ];
          purposes = ["DELETE_FP_ALL", ...slots.map(() => "DELETE_FP")];
          if (disableUser) {
            bodies.push(
              buildUpdateUserCommand({ pin, name: displayName, grp: 0 })
            );
            purposes.push("DISABLE_USER");
          }
        }
        const { batchId, commands } = await enqueueAdmsBatch({
          sn,
          bodies,
          jobId: args.jobId || null,
          deviceId: args.device?.id || null,
          purposes,
        });
        const wait = await waitForAdmsBatch(
          batchId,
          timeoutMs * Math.max(1, bodies.length),
          {
            // Missing finger / empty slot on K40
            tolerateReturnCodes: args.deleteEntireUser
              ? []
              : ["-1", "-10", "1"],
            requirePurposes: disableUser ? ["DISABLE_USER"] : null,
          }
        );
        if (!wait.ok) {
          return denyResult(wait.code || "HW_DELETE_FAILED", wait.error || "ADMS_DELETE_FAILED", {
            deviceOnline: true,
            batchId,
            commands: commands?.map((c) => c.cmdId),
          });
        }
        clearFingersFromPresence(sn, pin, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        setPresence(sn, pin, []);
        return {
          ok: true,
          dryRun: false,
          applied: true,
          deletedIndexes: slots,
          presentIndexes: [],
          deviceUserId: pin,
          message: args.deleteEntireUser ? "ADMS_DELETE_USER_OK" : "ADMS_DELETE_FP_OK",
          verifiedAbsent: true,
          batchId,
          userDisabled: disableUser,
        };
      });
    },

    async restoreTemplates(args = {}) {
      if (isStrictLifecycleDryRun(env)) {
        return denyResult(
          "STRICT_DRY_RUN_HARDWARE_FORBIDDEN",
          "Strict dry-run forbids hardware operation"
        );
      }
      const fingers = args.fingers || [];
      const fingerIndexes = fingers.map((f) => Number(f.fingerIndex));
      try {
        assertVerifiedBackupForHardware(args.backup);
      } catch (error) {
        return denyResult(error.code || "HW_UNVERIFIED_BACKUP", error.message);
      }

      return guarded(args, fingerIndexes, async ({ sn }) => {
        const pin = String(args.deviceUserId);
        const bodies = [];
        const purposes = [];
        bodies.push(
          buildUpdateUserCommand({
            pin,
            name:
              args.userName ||
              args.mapping?.fullName ||
              args.mapping?.memberCode ||
              "MEM",
            grp: 1,
          })
        );
        purposes.push("RESTORE_USER");

        const hashByFinger = new Map();
        for (const f of fingers) {
          const template = String(f.template || "");
          if (!template) {
            return denyResult("HW_RESTORE_FAILED", "Missing template for restore finger", {
              fingerIndex: f.fingerIndex,
            });
          }
          hashByFinger.set(Number(f.fingerIndex), checksumTemplate(template));
          bodies.push(
            buildUpdateFingerCommand({
              pin,
              fingerIndex: f.fingerIndex,
              template,
              valid: f.flag ?? 1,
            })
          );
          purposes.push("RESTORE_FP");
        }

        const { batchId } = await enqueueAdmsBatch({
          sn,
          bodies,
          jobId: args.jobId || null,
          deviceId: args.device?.id || null,
          purposes,
        });
        const wait = await waitForAdmsBatch(
          batchId,
          timeoutMs * Math.max(1, bodies.length)
        );

        for (const f of fingers) f.template = null;

        if (!wait.ok) {
          return denyResult(wait.code || "HW_RESTORE_FAILED", wait.error || "ADMS_RESTORE_FAILED", {
            deviceOnline: true,
            batchId,
          });
        }

        setPresence(sn, pin, fingerIndexes, hashByFinger);
        const readback = fingerIndexes.map((fingerIndex) => ({
          fingerIndex: Number(fingerIndex),
          present: true,
          plaintextSha256: hashByFinger.get(Number(fingerIndex)) || null,
        }));

        return {
          ok: true,
          dryRun: false,
          applied: true,
          verifyOk: false,
          readback,
          presentIndexes: fingerIndexes,
          deviceUserId: pin,
          message: "ADMS_RESTORE_OK_ACK_HASH",
          batchId,
        };
      });
    },
  };
}

/** @internal */
export function _clearAdmsPresenceCacheForTests() {
  presenceCache.clear();
}

/**
 * Factory when APPLY is enabled and caller wants ADMS-only port.
 */
export function createAdmsLifecycleDevicePortIfEnabled(env = process.env, deps = {}) {
  if (isStrictLifecycleDryRun(env) || !isBiometricLifecycleApplyEnabled(env)) {
    return null;
  }
  return createAdmsLifecycleDevicePort({
    env,
    allowlist: deps.allowlist || resolveLifecycleHwAllowlist(env),
    timeoutMs: deps.timeoutMs || admsCommandTimeoutMs(env),
  });
}
