import {
  runEnrollmentWorker,
  withSdkDevice,
  workerError,
} from "../enrollment/enrollment.runtime.js";

function tcpConfig(device) {
  return {
    ip: device.ipAddress,
    port: Number(device.port || 4370),
  };
}

function assertTcpDevice(device) {
  if (device.connectionMode !== "TCP" || !device.ipAddress) {
    const err = new Error(
      "Device authorization sync requires a TCP device with an IP address (COM SSR_EnableUser)"
    );
    err.statusCode = 400;
    throw err;
  }
  if (device.status !== "ACTIVE") {
    const err = new Error("Inactive devices cannot be synchronized");
    err.statusCode = 400;
    throw err;
  }
}

/**
 * @param {object} device
 * @returns {Promise<Array<{ userId: string, name: string, privilege: number, enabled: boolean }>>}
 */
export async function listDeviceUsersDetailed(device) {
  assertTcpDevice(device);
  const { ip, port } = tcpConfig(device);
  return withSdkDevice(async () => {
    const result = await runEnrollmentWorker(
      { action: "list-users", ip, port, timeoutSeconds: 60 },
      () => {}
    );
    if (!result.ok) throw workerError(result);
    return Array.isArray(result.users) ? result.users : [];
  });
}

/**
 * @param {object} device
 * @param {string} userId
 */
export async function getDeviceUserDetailed(device, userId) {
  assertTcpDevice(device);
  const { ip, port } = tcpConfig(device);
  return withSdkDevice(async () => {
    const result = await runEnrollmentWorker(
      {
        action: "get-user",
        ip,
        port,
        userId: String(userId),
        timeoutSeconds: 60,
      },
      () => {}
    );
    if (!result.ok) throw workerError(result);
    return result;
  });
}

/**
 * Non-destructive enable/disable via COM SSR_EnableUser.
 * Never deletes users or templates.
 * @param {object} device
 * @param {string} userId
 * @param {boolean} enabled
 */
export async function setDeviceUserEnabled(device, userId, enabled) {
  assertTcpDevice(device);
  const id = String(userId);
  if (id === "999") {
    const err = new Error("Device user 999 is reserved and was not changed");
    err.statusCode = 400;
    throw err;
  }
  const { ip, port } = tcpConfig(device);
  return withSdkDevice(async () => {
    const result = await runEnrollmentWorker(
      {
        action: "set-user-enabled",
        ip,
        port,
        userId: id,
        enabled: Boolean(enabled),
        timeoutSeconds: 60,
      },
      () => {}
    );
    if (!result.ok) {
      const error = workerError(result);
      error.sdkResult = result;
      throw error;
    }
    return result;
  });
}
