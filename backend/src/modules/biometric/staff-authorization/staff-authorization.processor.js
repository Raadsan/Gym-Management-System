import { prisma } from "../../../lib/prisma.js";
import { resolveStaffAuthorization } from "./staff-authorization.evaluate.js";
import { playStaffAuthorizationVoice } from "./staff-authorization.voice.js";

/**
 * Process a device punch that matches a UserBiometric mapping.
 * Writes StaffAuthorizationLog only — never MemberAttendance / DeviceAttendanceLog.
 *
 * @param {object} device
 * @param {object} record
 * @param {Date} scannedAt
 * @param {string} eventKey
 * @param {object} mapping UserBiometric with optional user include
 * @param {{ reprocess?: boolean, existingLog?: object | null, playVoice?: Function, source?: string }} [options]
 */
export async function processStaffDeviceEvent(
  device,
  record,
  scannedAt,
  eventKey,
  mapping,
  options = {}
) {
  const existing =
    options.existingLog !== undefined
      ? options.existingLog
      : await prisma.staffAuthorizationLog.findUnique({
          where: { eventKey },
        });
  if (existing && !options.reprocess) {
    return {
      duplicate: true,
      kind: "staff",
      reason: "eventKey already stored",
      outcome: existing.status === "ALLOWED" ? "STAFF_AUTHORIZED" : "STAFF_DENIED",
      decision: existing.status,
      staffLog: existing,
      attendanceCreated: false,
    };
  }

  // Same as trainers: authorize from user + biometric status only (no role permission gate).
  const evaluation = resolveStaffAuthorization({
    device,
    mapping,
  });

  let staffLog;
  if (options.reprocess && existing) {
    staffLog = await prisma.staffAuthorizationLog.update({
      where: { id: existing.id },
      data: {
        userId: evaluation.userId,
        deviceId: evaluation.deviceId,
        deviceUserId: evaluation.deviceUserId,
        status: evaluation.status,
        reason: evaluation.reason,
        scannedAt,
      },
    });
    return {
      duplicate: false,
      reprocessed: true,
      kind: "staff",
      outcome: evaluation.outcome,
      decision: evaluation.decision,
      staffLog,
      staff: {
        userId: evaluation.userId,
        fullName: evaluation.staffName,
        deviceId: evaluation.deviceId,
        deviceUserId: evaluation.deviceUserId,
        status: evaluation.status,
        reason: evaluation.reason,
      },
      attendanceCreated: false,
    };
  }

  try {
    staffLog = await prisma.staffAuthorizationLog.create({
      data: {
        userId: evaluation.userId,
        deviceId: evaluation.deviceId,
        deviceUserId: evaluation.deviceUserId,
        status: evaluation.status,
        reason: evaluation.reason,
        scannedAt,
        eventKey,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      const raced = await prisma.staffAuthorizationLog.findUnique({
        where: { eventKey },
      });
      if (raced) {
        return {
          duplicate: true,
          kind: "staff",
          reason: "eventKey unique constraint",
          outcome: raced.status === "ALLOWED" ? "STAFF_AUTHORIZED" : "STAFF_DENIED",
          decision: raced.status,
          staffLog: raced,
          attendanceCreated: false,
        };
      }
    }
    throw error;
  }

  // Post-authorization feedback only: new eventKey rows. Duplicates/reprocess skip voice.
  // Playback failures must not change the committed authorization decision.
  const playVoice = options.playVoice ?? playStaffAuthorizationVoice;
  const voice = await playVoice({
    device,
    decision: evaluation.decision,
    reason: evaluation.reason,
    eventKey,
  });

  return {
    duplicate: false,
    kind: "staff",
    outcome: evaluation.outcome,
    decision: evaluation.decision,
    staffLog,
    staff: {
      userId: evaluation.userId,
      fullName: evaluation.staffName,
      deviceId: evaluation.deviceId,
      deviceUserId: evaluation.deviceUserId,
      status: evaluation.status,
      reason: evaluation.reason,
    },
    attendanceCreated: false,
    voice,
  };
}

/**
 * Load UserBiometric for a punch (any status). Null if not a staff mapping.
 * @param {string} deviceId
 * @param {string} deviceUserId
 */
export async function findStaffBiometricMapping(deviceId, deviceUserId) {
  const id = String(deviceUserId ?? "").trim();
  if (!id) return null;
  return prisma.userBiometric.findUnique({
    where: {
      deviceId_deviceUserId: { deviceId, deviceUserId: id },
    },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          status: true,
          roleId: true,
          role: { select: { id: true, name: true, status: true } },
        },
      },
    },
  });
}
