import { prisma } from "../../../lib/prisma.js";
import { processDeviceEvent } from "../attendance/attendance.processor.js";
import { parseAttlogBody } from "./adms.attlog.js";

/**
 * Resolve a registered biometric device by ADMS serial (SN query param).
 * @param {string} serialNumber
 */
export async function findAdmsDeviceBySerial(serialNumber) {
  const sn = String(serialNumber ?? "").trim();
  if (!sn) return null;
  return prisma.biometricDevice.findUnique({
    where: { serialNumber: sn },
  });
}

/**
 * @param {object} device
 * @returns {{ ok: true } | { ok: false, code: string, message: string }}
 */
export function assertAdmsDeviceAcceptable(device) {
  if (!device) {
    return { ok: false, code: "UNKNOWN_DEVICE", message: "Unknown device serial" };
  }
  if (device.status !== "ACTIVE") {
    return { ok: false, code: "DEVICE_INACTIVE", message: "Device is inactive" };
  }
  // Prefer ADMS mode, but accept TCP-registered devices that push ADMS so lab
  // testing can proceed without auto-changing connectionMode (per safety rules).
  // Dedup via eventKey still protects double ingest if TCP polling also runs.
  return { ok: true };
}

/**
 * Build GET /iclock/cdata options reply (plain text).
 * @param {string} sn
 */
export function buildCdataOptionsReply(sn) {
  const serial = String(sn || "").trim() || "UNKNOWN";
  return [
    `GET OPTION FROM: ${serial}`,
    "ATTLOGStamp=None",
    // 0 = upload OPERLOG including FP templates after enroll (needed for renew restore).
    "OPERLOGStamp=0",
    "ATTPHOTOStamp=None",
    "ErrorDelay=30",
    "Delay=10",
    "TransTimes=00:00;14:05",
    "TransInterval=1",
    "TransFlag=TransData AttLog OpLog EnrollUser EnrollFP ChgFP AttPhoto",
    "Realtime=1",
    "Encrypt=None",
    "ServerVer=2.2.14",
    "",
  ].join("\n");
}

/**
 * Process ATTLOG body for a known device.
 * @param {object} device
 * @param {string|Buffer} body
 */
export async function processAttlogUpload(device, body) {
  const parsed = parseAttlogBody(body);
  const summary = {
    received: parsed.totalLines,
    valid: parsed.records.length,
    invalid: parsed.invalid.length,
    processed: 0,
    duplicates: 0,
    allowed: 0,
    denied: 0,
    errors: 0,
    invalidDetails: parsed.invalid.slice(0, 20),
  };

  for (const record of parsed.records) {
    try {
      const result = await processDeviceEvent(
        device,
        {
          deviceUserId: record.deviceUserId,
          recordTime: record.recordTime,
          userSn: record.userSn,
          ip: null,
        },
        { source: "adms" }
      );
      if (result.duplicate) {
        summary.duplicates += 1;
      } else {
        summary.processed += 1;
        const decision = result.decision ?? result.staffLog?.status ?? null;
        if (decision === "ALLOWED") summary.allowed += 1;
        else if (decision === "DENIED") summary.denied += 1;
      }
    } catch (error) {
      summary.errors += 1;
      console.error(
        "[adms-attlog]",
        JSON.stringify({
          deviceId: device.id,
          serialNumber: device.serialNumber,
          deviceUserId: record.deviceUserId,
          recordTime: record.recordTime,
          error: error?.message || String(error),
        })
      );
    }
  }

  // Device expects OK: <count> for accepted ATTLOG lines so it does not retransmit.
  // Count valid lines that were handled without throw (processed + duplicates).
  const ackCount = summary.processed + summary.duplicates;
  return { summary, ackBody: `OK: ${ackCount}` };
}

/**
 * Touch device lastSeen / connection for observability (no schema change).
 * @param {string} deviceId
 */
export async function markAdmsDeviceSeen(deviceId) {
  try {
    await prisma.biometricDevice.update({
      where: { id: deviceId },
      data: {
        lastSeenAt: new Date(),
        connectionStatus: "ONLINE",
      },
    });
  } catch (error) {
    console.warn(
      "[adms]",
      JSON.stringify({
        deviceId,
        warn: "markAdmsDeviceSeen failed",
        error: error?.message || String(error),
      })
    );
  }
}
