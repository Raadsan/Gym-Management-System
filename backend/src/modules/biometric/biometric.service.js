import { deviceConnection } from "./device.connection.js";

/**
 * Test ZK protocol connectivity to the configured K40 Pro.
 */
export async function testDeviceConnection() {
  return deviceConnection.testConnection();
}

/**
 * Return live device information (user/log capacity counters).
 */
export async function getDeviceInformation() {
  return deviceConnection.getInfo();
}

/**
 * Memory snapshot only (no device command). Prefer {@link getActiveDeviceStatus}.
 */
export function getDeviceConnectionStatus() {
  return deviceConnection.getStatus();
}

/**
 * Active health probe — sends a real ZK command and returns normalized status.
 */
export async function getActiveDeviceStatus() {
  return deviceConnection.probeHealth();
}

/**
 * Read raw attendance logs from the K40 Pro. Does not write gym attendance rows
 * and does not clear device logs.
 * @param {{ limit?: number, offset?: number }} [options]
 */
export async function getDeviceAttendanceLogs(options = {}) {
  return deviceConnection.getAttendanceLogs(options);
}

/**
 * Close the active ZK session if one is open.
 */
export async function disconnectDevice() {
  return deviceConnection.disconnect();
}
