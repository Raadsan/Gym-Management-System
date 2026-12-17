import { checksumTemplate } from "../biometric-poc/biometric-poc.crypto.js";
import {
  assertStagingHardwareForbidden,
  isBiometricLifecycleApplyEnabled,
  isStrictLifecycleDryRun,
} from "./lifecycle.gates.js";
import {
  assertLifecycleHardwareTargetAllowed,
  assertProductionApplyNotOnHold,
  assertVerifiedBackupForHardware,
  resolveLifecycleHwAllowlist,
} from "./lifecycle.hardware-allowlist.js";
import { isVerifiedBackup } from "./lifecycle.orchestration.js";

/**
 * Device port for lifecycle COM operations.
 * APPLY=false → dry-run noop (never COM).
 * APPLY=true → allowlisted COM via enrollment.worker.ps1 + device lock.
 *
 * Contract:
 * - probeTemplates → { ok, deviceOnline, presentIndexes, readback: [{ fingerIndex, present, plaintextSha256 }] }
 * - restoreTemplates → { ok, applied, readback: [...], verifyOk ignored by jobs }
 */

export function createNoopDevicePort() {
  return {
    async probeTemplates({ deviceUserId, fingerIndexes }) {
      return {
        ok: true,
        dryRun: true,
        applied: false,
        deviceOnline: true,
        userFound: true,
        presentIndexes: [],
        readback: (fingerIndexes || []).map((fingerIndex) => ({
          fingerIndex: Number(fingerIndex),
          present: false,
          plaintextSha256: null,
        })),
        deviceUserId: String(deviceUserId),
        fingerIndexes: fingerIndexes || [],
        message: "DRY_RUN_PROBE",
      };
    },
    async deleteFingers({ deviceUserId, fingerIndexes }) {
      return {
        ok: true,
        dryRun: true,
        applied: false,
        deletedIndexes: fingerIndexes || [],
        deviceUserId: String(deviceUserId),
        message: "DRY_RUN_DELETE_BLOCKED_APPLY_FALSE",
      };
    },
    async restoreTemplates({ deviceUserId, fingers }) {
      return {
        ok: true,
        dryRun: true,
        applied: false,
        restored: (fingers || []).map((f) => ({
          fingerIndex: f.fingerIndex,
          verified: false,
        })),
        verifyOk: true,
        readback: (fingers || []).map((f) => ({
          fingerIndex: Number(f.fingerIndex),
          present: false,
          plaintextSha256: null,
        })),
        deviceUserId: String(deviceUserId),
        message: "DRY_RUN_RESTORE_BLOCKED_APPLY_FALSE",
      };
    },
  };
}

function targetFromArgs(args = {}) {
  return {
    ip: args.device?.ipAddress || args.ipAddress || args.ip,
    serial: args.device?.serialNumber || args.serialNumber || args.serial,
    port: args.device?.port ?? args.port,
    deviceId: args.device?.id || args.deviceId || null,
    memberId: args.mapping?.memberId || args.memberId || null,
    mappingId: args.mapping?.id || args.mappingId || args.memberBiometricId || null,
    deviceUserId: args.deviceUserId,
    memberCode: args.mapping?.memberCode || args.memberCode,
    fingerIndexes:
      args.fingerIndexes ||
      (args.fingers || []).map((f) => Number(f.fingerIndex)) ||
      (args.fingerIndex != null ? [Number(args.fingerIndex)] : []),
  };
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

/**
 * COM-backed lifecycle port. Injectable worker for unit tests (no live COM).
 */
export function createComLifecycleDevicePort({
  env = process.env,
  allowlist = resolveLifecycleHwAllowlist(env),
  withSdkDevice,
  runEnrollmentWorker,
  timeoutSeconds = 90,
} = {}) {
  if (typeof withSdkDevice !== "function" || typeof runEnrollmentWorker !== "function") {
    throw new Error("createComLifecycleDevicePort requires withSdkDevice and runEnrollmentWorker");
  }

  /** Inject live IP/serial identity expectations on every COM payload. */
  function withIdentity(payload, { ip, port }) {
    // Staging/single: allowlist.ip/serial. Production entries: empty top-level —
    // fall back to connect IP + env serial (entry match already enforced in guarded).
    const expectedIp = String(allowlist.ip || ip || "").trim();
    const expectedSerial = String(
      allowlist.serial ||
        allowlist.entries?.[0]?.serial ||
        env.ZK_DEVICE_SERIAL ||
        ""
    ).trim();
    return {
      ...payload,
      ip,
      port,
      expectedIp,
      expectedSerial,
      timeoutSeconds: payload.timeoutSeconds ?? timeoutSeconds,
    };
  }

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
      // Fail closed for duplicate-template (or other) APPLY holds — even if allowlisted.
      assertProductionApplyNotOnHold(targetFromArgs(args), env);
    } catch (error) {
      return denyResult(error.code || "HW_ALLOWLIST", error.message, {
        detail: error.detail || null,
      });
    }

    const ip = String(args.device?.ipAddress || "").trim();
    const port = Number(args.device?.port || 4370);
    if (!ip) {
      return denyResult("HW_MISSING_IP", "Device IP is required for lifecycle COM");
    }
    // Live IP gate: Connect_Net target must equal allowlisted IP (assert already matched).
    // Staging single-target uses allowlist.ip; production entries already validated.
    if (allowlist.mode !== "entries" && allowlist.ip && ip !== allowlist.ip) {
      return denyResult("HW_ALLOWLIST_IP", "Lifecycle hardware blocked: connect IP not allowlisted");
    }

    try {
      return await withSdkDevice(async () => run({ ip, port }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const offline =
        /timeout|unavailable|ended without|connect|ECONN|sdk worker/i.test(msg);
      return denyResult(
        offline ? "HW_DEVICE_OFFLINE_OR_TIMEOUT" : "HW_COM_FAILURE",
        msg,
        { deviceOnline: !offline }
      );
    }
  }

  async function exportFingerMeta({ ip, port, deviceUserId, fingerIndexes }) {
    const result = await runEnrollmentWorker(
      withIdentity(
        {
          action: "export-templates",
          userId: String(deviceUserId),
        },
        { ip, port }
      ),
      () => {}
    );
    if (!result?.ok) {
      const code = result?.code || "EXPORT_FAILED";
      // Empty PIN (no templates yet) is a successful online probe — required
      // before restore. Do not treat NO_TEMPLATES as device-offline.
      if (code === "NO_TEMPLATES") {
        const wanted = new Set((fingerIndexes || []).map(Number));
        const readback = [...wanted].map((fingerIndex) => ({
          fingerIndex,
          present: false,
          plaintextSha256: null,
        }));
        return {
          ok: true,
          deviceOnline: true,
          presentIndexes: [],
          readback,
          userFound: true,
          code,
        };
      }
      return {
        ok: false,
        deviceOnline: code !== "DEVICE_OFFLINE",
        error: result?.error || code,
        code,
        presentIndexes: [],
        readback: [],
      };
    }

    const wanted = new Set((fingerIndexes || []).map(Number));
    const presentIndexes = [];
    const readback = [];
    for (const finger of result.fingers || []) {
      const idx = Number(finger.fingerIndex);
      if (wanted.size && !wanted.has(idx)) continue;
      let sha = null;
      if (finger.template) {
        sha = checksumTemplate(finger.template);
        finger.template = null;
      }
      presentIndexes.push(idx);
      readback.push({
        fingerIndex: idx,
        present: true,
        plaintextSha256: sha,
        length: finger.length ?? null,
      });
    }
    for (const idx of wanted) {
      if (!presentIndexes.includes(idx)) {
        readback.push({ fingerIndex: idx, present: false, plaintextSha256: null });
      }
    }
    return {
      ok: true,
      deviceOnline: true,
      presentIndexes,
      readback,
      userFound: Boolean(result.userFound ?? true),
    };
  }

  return {
    allowlist,
    async probeTemplates(args = {}) {
      const fingerIndexes = (args.fingerIndexes || []).map(Number);
      return guarded(args, fingerIndexes, async ({ ip, port }) => {
        const meta = await exportFingerMeta({
          ip,
          port,
          deviceUserId: args.deviceUserId,
          fingerIndexes,
        });
        if (!meta.ok) {
          const identityFail =
            meta.code === "DEVICE_SERIAL_MISMATCH" ||
            meta.code === "DEVICE_IP_MISMATCH" ||
            meta.code === "DEVICE_IDENTITY_UNAVAILABLE";
          return denyResult(
            identityFail ? meta.code : "HW_PROBE_FAILED",
            meta.error || "PROBE_FAILED",
            { deviceOnline: meta.deviceOnline !== false }
          );
        }
        return {
          ok: true,
          dryRun: false,
          applied: false,
          deviceOnline: true,
          userFound: meta.userFound,
          presentIndexes: meta.presentIndexes,
          readback: meta.readback,
          deviceUserId: String(args.deviceUserId),
          fingerIndexes,
          message: "COM_PROBE_OK",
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

      return guarded(args, fingerIndexes, async ({ ip, port }) => {
        for (const fingerIndex of fingerIndexes) {
          const del = await runEnrollmentWorker(
            withIdentity(
              {
                action: "delete-finger",
                userId: String(args.deviceUserId),
                fingerIndex: Number(fingerIndex),
                confirmDelete: true,
              },
              { ip, port }
            ),
            () => {}
          );
          if (!del?.ok) {
            const code = del?.code || "HW_DELETE_FAILED";
            const identityFail =
              code === "DEVICE_SERIAL_MISMATCH" ||
              code === "DEVICE_IP_MISMATCH" ||
              code === "DEVICE_IDENTITY_UNAVAILABLE";
            return denyResult(identityFail ? code : "HW_DELETE_FAILED", del?.error || code, {
              fingerIndex,
            });
          }
        }
        const post = await exportFingerMeta({
          ip,
          port,
          deviceUserId: args.deviceUserId,
          fingerIndexes,
        });
        // Fail-closed: a failed/malformed post-delete export must NEVER count
        // as proof of absence (empty presentIndexes on ok:false is uncertain).
        if (!post || post.ok !== true) {
          const code =
            post?.code === "DEVICE_OFFLINE"
              ? "DEVICE_OFFLINE"
              : post?.code || "HW_DELETE_VERIFY_FAILED";
          return denyResult(
            code,
            post?.error || "POST_DELETE_PROBE_FAILED",
            {
              deviceOnline: post?.deviceOnline !== false,
              presentIndexes: [],
              applied: false,
            }
          );
        }
        if (!Array.isArray(post.presentIndexes)) {
          return denyResult(
            "HW_DELETE_VERIFY_MALFORMED",
            "Malformed post-delete export (presentIndexes missing)",
            { deviceOnline: true, presentIndexes: [], applied: false }
          );
        }
        const stillPresent = post.presentIndexes.filter((i) =>
          fingerIndexes.includes(Number(i))
        );
        if (stillPresent.length) {
          return denyResult("HW_DELETE_NOT_CONFIRMED", "Template still present after delete", {
            stillPresent,
            applied: false,
          });
        }
        return {
          ok: true,
          dryRun: false,
          applied: true,
          deletedIndexes: fingerIndexes,
          presentIndexes: post.presentIndexes,
          deviceUserId: String(args.deviceUserId),
          message: "COM_DELETE_OK",
          verifiedAbsent: true,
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

      return guarded(args, fingerIndexes, async ({ ip, port }) => {
        const restore = await runEnrollmentWorker(
          withIdentity(
            {
              action: "restore-templates",
              userId: String(args.deviceUserId),
              name:
                args.userName ||
                args.mapping?.fullName ||
                args.mapping?.memberCode ||
                "MEM",
              fingers: fingers.map((f) => ({
                fingerIndex: Number(f.fingerIndex),
                flag: f.flag ?? 1,
                template: f.template,
              })),
              timeoutSeconds: Math.max(timeoutSeconds, 120),
            },
            { ip, port }
          ),
          () => {}
        );
        // Best-effort wipe of plaintext copies in the request payload
        for (const f of fingers) f.template = null;

        if (!restore?.ok) {
          return denyResult(
            "HW_RESTORE_FAILED",
            restore?.error || restore?.code || "RESTORE_FAILED",
            { failed: restore?.failed || null }
          );
        }

        // Independent read-back — never trust worker verifyOk alone.
        const read = await exportFingerMeta({
          ip,
          port,
          deviceUserId: args.deviceUserId,
          fingerIndexes,
        });
        return {
          ok: Boolean(read.ok),
          dryRun: false,
          applied: true,
          verifyOk: false, // intentionally unused by jobs
          readback: read.readback || [],
          presentIndexes: read.presentIndexes || [],
          deviceUserId: String(args.deviceUserId),
          message: "COM_RESTORE_OK_READBACK_REQUIRED",
          error: read.ok ? null : read.error || "READBACK_FAILED",
        };
      });
    },
  };
}

function connectionModeOf(args = {}) {
  return String(
    args.device?.connectionMode || args.connectionMode || "TCP"
  )
    .trim()
    .toUpperCase();
}

/**
 * Factory used by jobs/scheduler.
 * APPLY=false → noop. APPLY=true → multiplex COM (TCP) vs ADMS by device.connectionMode.
 * Pass deps.withSdkDevice / deps.runEnrollmentWorker in tests (never live COM).
 */
export function createLifecycleDevicePort(env = process.env, deps = {}) {
  // Fail closed: strict dry-run and APPLY=false never receive a COM-backed port.
  if (isStrictLifecycleDryRun(env) || !isBiometricLifecycleApplyEnabled(env)) {
    return createNoopDevicePort();
  }
  assertStagingHardwareForbidden(env);

  const allowlist = deps.allowlist || resolveLifecycleHwAllowlist(env);
  const baseWithSdk =
    deps.withSdkDevice ||
    (async (task) => {
      const m = await import("../enrollment/enrollment.runtime.js");
      return m.withSdkDevice(task);
    });
  const runEnrollmentWorker =
    deps.runEnrollmentWorker ||
    (async (payload, onProgress) => {
      const m = await import("../enrollment/enrollment.runtime.js");
      return m.runEnrollmentWorker(payload, onProgress || (() => {}));
    });

  // Shared exclusive ownership: in-process SDK queue + cross-process lockfile.
  const withSdkDevice =
    deps.skipExclusiveLock === true
      ? baseWithSdk
      : async (task) => {
          const { withExclusiveDeviceOwnership } = await import(
            "../device-exclusive-lock.js"
          );
          const serial =
            allowlist.serial ||
            allowlist.entries?.[0]?.serial ||
            env.ZK_DEVICE_SERIAL ||
            "lifecycle-device";
          return withExclusiveDeviceOwnership(task, {
            serial,
            withSdkDevice: baseWithSdk,
            timeoutMs: Number(deps.lockTimeoutMs) || 120_000,
            useCrossProcessLock: deps.useCrossProcessLock !== false,
          });
        };

  const comPort = createComLifecycleDevicePort({
    env,
    allowlist,
    withSdkDevice,
    runEnrollmentWorker,
    timeoutSeconds: deps.timeoutSeconds || 90,
  });

  let admsPort = deps.admsPort || null;
  async function getAdmsPort() {
    if (admsPort) return admsPort;
    const { createAdmsLifecycleDevicePort } = await import(
      "./lifecycle.adms-device-port.js"
    );
    admsPort = createAdmsLifecycleDevicePort({
      env,
      allowlist,
      timeoutMs: deps.admsTimeoutMs,
    });
    return admsPort;
  }

  async function selectPort(args) {
    if (connectionModeOf(args) === "ADMS") {
      return getAdmsPort();
    }
    return comPort;
  }

  return {
    allowlist,
    mode: "MULTIPLEX",
    async probeTemplates(args = {}) {
      const port = await selectPort(args);
      return port.probeTemplates(args);
    },
    async deleteFingers(args = {}) {
      const port = await selectPort(args);
      return port.deleteFingers(args);
    },
    async restoreTemplates(args = {}) {
      const port = await selectPort(args);
      return port.restoreTemplates(args);
    },
  };
}
