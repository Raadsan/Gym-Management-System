/**
 * Shared exclusive device ownership for RT attendance + lifecycle COM.
 *
 * In-process: serializes via deviceConnection.runWhileSdkOwnsDevice (pauses RT).
 * Cross-process: optional advisory lockfile so a second Node process cannot
 * start COM while another holds the device (fail closed on timeout/contention).
 *
 * Never connects to hardware by itself.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_LOCK_DIR = path.join(os.tmpdir(), "gym-zk-device-locks");

function lockPathFor(serialOrKey) {
  const key = String(serialOrKey || "default")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 80);
  return path.join(DEFAULT_LOCK_DIR, `${key}.lock`);
}

/**
 * Try to acquire a cross-process advisory lockfile.
 * Fail closed on timeout. Recovers stale locks from crashed processes (pid dead).
 */
export async function acquireCrossProcessDeviceLock({
  serial,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  pollMs = 100,
  now = Date.now,
  isPidAlive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  },
  fsApi = fs,
} = {}) {
  if (!serial) {
    const err = new Error("Device serial is required for exclusive lock");
    err.code = "DEVICE_LOCK_SERIAL_REQUIRED";
    throw err;
  }
  if (typeof fsApi.mkdirSync === "function") {
    fsApi.mkdirSync(DEFAULT_LOCK_DIR, { recursive: true });
  }

  const file = lockPathFor(serial);
  const deadline = now() + Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS);
  const payload = () =>
    JSON.stringify({
      pid: process.pid,
      serial: String(serial),
      acquiredAt: new Date(now()).toISOString(),
    });

  while (now() <= deadline) {
    try {
      const fd = fsApi.openSync(file, "wx");
      try {
        fsApi.writeFileSync(fd, payload(), "utf8");
      } finally {
        fsApi.closeSync(fd);
      }
      return {
        file,
        release() {
          try {
            fsApi.unlinkSync(file);
          } catch {
            /* ignore */
          }
        },
      };
    } catch (error) {
      if (error?.code !== "EEXIST") {
        const err = new Error(
          error instanceof Error ? error.message : "Device lock acquire failed"
        );
        err.code = "DEVICE_LOCK_FAILED";
        throw err;
      }
      // Stale lock recovery: owner pid gone → remove and retry.
      try {
        const raw = fsApi.readFileSync(file, "utf8");
        const parsed = JSON.parse(raw);
        const ownerPid = Number(parsed?.pid);
        if (Number.isInteger(ownerPid) && ownerPid > 0 && !isPidAlive(ownerPid)) {
          try {
            fsApi.unlinkSync(file);
            continue;
          } catch {
            /* race — retry loop */
          }
        }
      } catch {
        /* unreadable lock — wait for timeout */
      }
      await new Promise((r) => setTimeout(r, Math.max(10, Number(pollMs) || 100)));
    }
  }

  const err = new Error("Timed out waiting for exclusive device lock");
  err.code = "DEVICE_LOCK_TIMEOUT";
  throw err;
}

/**
 * Run task under in-process SDK ownership + optional cross-process lockfile.
 * @template T
 */
export async function withExclusiveDeviceOwnership(task, options = {}) {
  const {
    serial,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    withSdkDevice,
    useCrossProcessLock = Boolean(serial),
    acquireLock = acquireCrossProcessDeviceLock,
  } = options;

  if (typeof withSdkDevice !== "function") {
    const err = new Error("withSdkDevice is required for exclusive device ownership");
    err.code = "DEVICE_LOCK_SDK_REQUIRED";
    throw err;
  }

  let cross = null;
  try {
    if (useCrossProcessLock && serial) {
      cross = await acquireLock({ serial, timeoutMs });
    }

    const result = await Promise.race([
      withSdkDevice(task),
      new Promise((_, reject) => {
        const t = setTimeout(() => {
          const err = new Error("Exclusive SDK ownership timed out");
          err.code = "DEVICE_LOCK_TIMEOUT";
          reject(err);
        }, Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
        if (typeof t.unref === "function") t.unref();
      }),
    ]);
    return result;
  } finally {
    if (cross && typeof cross.release === "function") {
      cross.release();
    }
  }
}

export const _test = {
  lockPathFor,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_LOCK_DIR,
};
