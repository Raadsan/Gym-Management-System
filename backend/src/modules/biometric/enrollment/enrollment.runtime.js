import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { deviceConnection } from "../device.connection.js";

const workerPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "enrollment.worker.ps1"
);

export function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export function powershellPath() {
  return (
    process.env.ZK_SDK_POWERSHELL ||
    "C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe"
  );
}

/** True when the 32-bit PowerShell + worker script exist (Windows COM enroll). */
export function isSdkWorkerAvailable() {
  try {
    return fs.existsSync(powershellPath()) && fs.existsSync(workerPath);
  } catch {
    return false;
  }
}

export function enrollTimeoutSeconds() {
  const requested = Number(process.env.ZK_ENROLL_TIMEOUT_SECONDS);
  return Number.isFinite(requested) && requested >= 30 ? requested : 120;
}

/**
 * Hold the exclusive device queue while the 32-bit SDK worker owns the device.
 * @template T
 * @param {() => Promise<T>} task
 */
export function withSdkDevice(task) {
  return deviceConnection.runWhileSdkOwnsDevice(task);
}

/**
 * Spawn enrollment.worker.ps1. Privilege 0 (Normal User) is enforced inside the worker.
 * @param {object} payload
 * @param {(progress: string) => void} onProgress
 * @param {string | null} cancelFile
 */
export function runEnrollmentWorker(payload, onProgress, cancelFile) {
  const executable = powershellPath();
  if (!fs.existsSync(executable)) {
    return Promise.reject(httpError("The 32-bit SDK worker is not available", 503));
  }
  if (!fs.existsSync(workerPath)) {
    return Promise.reject(httpError("The SDK worker script is missing", 503));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(
      executable,
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", workerPath],
      { windowsHide: true }
    );
    let stdout = "";
    let stderr = "";
    let settled = false;
    const killTimer = setTimeout(() => {
      child.kill();
    }, (Number(payload.timeoutSeconds) + 20) * 1000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      const lines = stdout.split(/\r?\n/);
      stdout = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const message = JSON.parse(line);
          if (message.progress) onProgress(message.progress);
          if (Object.prototype.hasOwnProperty.call(message, "ok")) {
            settled = true;
            resolve(message);
          }
        } catch {
          stderr += line;
        }
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(killTimer);
      reject(httpError(`SDK worker unavailable: ${error.message}`, 503));
    });
    child.on("close", () => {
      clearTimeout(killTimer);
      if (settled) return;
      const detail = stderr.trim().slice(0, 300);
      reject(httpError(detail || "SDK worker ended without a result", 502));
    });
    child.stdin.end(JSON.stringify({ ...payload, cancelFile }));
  });
}

export function workerError(result) {
  const code = result.code || "ENROLL_FAILED";
  const status = code === "DEVICE_OFFLINE" ? 503 : 502;
  return httpError(result.error || "Fingerprint enrollment failed", status);
}
