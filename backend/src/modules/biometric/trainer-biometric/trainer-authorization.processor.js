import { prisma } from "../../../lib/prisma.js";
import { playStaffAuthorizationVoice } from "../staff-authorization/staff-authorization.voice.js";

/**
 * Load TrainerBiometric for a punch. Null if not a trainer mapping.
 */
export async function findTrainerBiometricMapping(deviceId, deviceUserId) {
  const id = String(deviceUserId ?? "").trim();
  if (!id) return null;
  return prisma.trainerBiometric.findUnique({
    where: {
      deviceId_deviceUserId: { deviceId, deviceUserId: id },
    },
    include: {
      trainer: {
        select: {
          id: true,
          fullName: true,
          trainerCode: true,
          status: true,
        },
      },
    },
  });
}

function resolveTrainerAuthorization({ device, mapping }) {
  const trainer = mapping.trainer;
  const base = {
    kind: "trainer",
    trainerId: mapping.trainerId,
    trainerName: trainer?.fullName ?? null,
    trainerCode: trainer?.trainerCode ?? null,
    deviceId: device.id,
    deviceUserId: String(mapping.deviceUserId),
    trainerBiometricId: mapping.id,
  };

  if (device.status !== "ACTIVE") {
    return {
      ...base,
      outcome: "TRAINER_DENIED",
      decision: "DENIED",
      status: "DENIED",
      reason: "DEVICE_INACTIVE",
    };
  }

  if (
    mapping.status !== "ACTIVE" ||
    mapping.authorizationStatus !== "ENABLED" ||
    mapping.deviceTemplateState === "REMOVED" ||
    mapping.restoreRequiredUntilVerified
  ) {
    return {
      ...base,
      outcome: "TRAINER_DENIED",
      decision: "DENIED",
      status: "DENIED",
      reason: "BIOMETRIC_INACTIVE",
    };
  }

  if (!trainer || trainer.status !== "ACTIVE") {
    return {
      ...base,
      outcome: "TRAINER_DENIED",
      decision: "DENIED",
      status: "DENIED",
      reason: "USER_INACTIVE",
    };
  }

  return {
    ...base,
    outcome: "TRAINER_AUTHORIZED",
    decision: "ALLOWED",
    status: "ALLOWED",
    reason: null,
  };
}

/**
 * Process a device punch that matches a TrainerBiometric mapping.
 * Writes TrainerAuthorizationLog only — never MemberAttendance.
 */
export async function processTrainerDeviceEvent(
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
      : await prisma.trainerAuthorizationLog.findUnique({
          where: { eventKey },
        });
  if (existing && !options.reprocess) {
    return {
      duplicate: true,
      kind: "trainer",
      reason: "eventKey already stored",
      outcome: existing.status === "ALLOWED" ? "TRAINER_AUTHORIZED" : "TRAINER_DENIED",
      decision: existing.status,
      trainerLog: existing,
      attendanceCreated: false,
    };
  }

  const evaluation = resolveTrainerAuthorization({ device, mapping });

  let trainerLog;
  try {
    trainerLog = await prisma.trainerAuthorizationLog.create({
      data: {
        trainerId: evaluation.trainerId,
        deviceId: evaluation.deviceId,
        trainerBiometricId: evaluation.trainerBiometricId,
        deviceUserId: evaluation.deviceUserId,
        status: evaluation.status,
        reason: evaluation.reason,
        scannedAt,
        eventKey,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      const raced = await prisma.trainerAuthorizationLog.findUnique({
        where: { eventKey },
      });
      if (raced) {
        return {
          duplicate: true,
          kind: "trainer",
          reason: "eventKey unique constraint",
          outcome: raced.status === "ALLOWED" ? "TRAINER_AUTHORIZED" : "TRAINER_DENIED",
          decision: raced.status,
          trainerLog: raced,
          attendanceCreated: false,
        };
      }
    }
    throw error;
  }

  const playVoice = options.playVoice ?? playStaffAuthorizationVoice;
  const voice = await playVoice({
    device,
    decision: evaluation.decision,
    reason: evaluation.reason,
    eventKey,
  });

  return {
    duplicate: false,
    kind: "trainer",
    outcome: evaluation.outcome,
    decision: evaluation.decision,
    trainerLog,
    trainer: {
      trainerId: evaluation.trainerId,
      fullName: evaluation.trainerName,
      trainerCode: evaluation.trainerCode,
      deviceId: evaluation.deviceId,
      deviceUserId: evaluation.deviceUserId,
      status: evaluation.status,
      reason: evaluation.reason,
    },
    attendanceCreated: false,
    voice,
  };
}
