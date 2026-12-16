import * as biometricService from "./biometric.service.js";

export async function testDeviceConnection(_req, res) {
  const data = await biometricService.testDeviceConnection();
  res.json({ ok: true, data });
}

export async function getDeviceInformation(_req, res) {
  const data = await biometricService.getDeviceInformation();
  res.json({ ok: true, data });
}

/**
 * Active device health status (probes the K40 Pro).
 * Always returns 200 with connectionStatus/isOnline so clients can poll safely.
 */
export async function getDeviceConnectionStatus(_req, res) {
  const data = await biometricService.getActiveDeviceStatus();
  res.json({ ok: true, data });
}

export async function getDeviceAttendanceLogs(req, res) {
  const data = await biometricService.getDeviceAttendanceLogs({
    limit: req.query.limit,
    offset: req.query.offset,
  });
  res.json({ ok: true, data });
}

export async function disconnectDevice(_req, res) {
  const data = await biometricService.disconnectDevice();
  res.json({ ok: true, data });
}
