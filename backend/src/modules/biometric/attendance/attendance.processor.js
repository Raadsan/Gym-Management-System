import { prisma } from "../../../lib/prisma.js";
import {
  findStaffBiometricMapping,
  processStaffDeviceEvent,
} from "../staff-authorization/staff-authorization.processor.js";
import { playStaffAuthorizationVoice } from "../staff-authorization/staff-authorization.voice.js";
import {
  findTrainerBiometricMapping,
  processTrainerDeviceEvent,
} from "../trainer-biometric/trainer-authorization.processor.js";
import { OPEN_LIFECYCLE_JOB_STATUSES } from "../enrollment/enrollment-affordance.helper.js";
import { evaluateBiometricAttendanceGates } from "./attendance.biometric-gates.js";
import {
  attendanceDateValue,
  buildEventKey,
  chooseMembership,
  eventKeysForRecord,
  moneyCents,
  sumPaymentCents,
} from "./attendance.helpers.js";

const memberInclude = {
  memberships: { include: { payments: true, plan: { select: { id: true, name: true } } } },
  branch: { select: { id: true, branchName: true, branchCode: true } },
};

/**
 * Validate one device punch and store the result.
 * Staff UserBiometric and TrainerBiometric mappings are handled first and never
 * create MemberAttendance. A repeated event key is returned as a duplicate and
 * is not written again. RT and poll share the same pipeline — duplicates skip
 * voice and DB writes.
 */
export async function processDeviceEvent(device, record, options = {}) {
  const started = Date.now();
  const scannedAt = new Date(record.recordTime);
  if (Number.isNaN(scannedAt.getTime())) {
    const err = new Error("Attendance record has no valid timestamp");
    err.statusCode = 400;
    throw err;
  }
  const eventKey = buildEventKey(device.id, record);
  const deviceUserId = String(record.deviceUserId ?? "").trim();

  const staffMapping = await findStaffBiometricMapping(device.id, deviceUserId);
  if (staffMapping) {
    const staffExisting = await findLogByEventKeys(
      prisma.staffAuthorizationLog,
      device.id,
      record
    );
    const result = await processStaffDeviceEvent(
      device,
      record,
      scannedAt,
      eventKey,
      staffMapping,
      { ...options, existingLog: staffExisting }
    );
    logAttendanceEvent({
      source: options.source,
      eventKey,
      deviceId: device.id,
      deviceUserId,
      result,
      processingMs: Date.now() - started,
    });
    return result;
  }

  const trainerMapping = await findTrainerBiometricMapping(device.id, deviceUserId);
  if (trainerMapping) {
    const trainerExisting = await findLogByEventKeys(
      prisma.trainerAuthorizationLog,
      device.id,
      record
    );
    const result = await processTrainerDeviceEvent(
      device,
      record,
      scannedAt,
      eventKey,
      trainerMapping,
      { ...options, existingLog: trainerExisting }
    );
    logAttendanceEvent({
      source: options.source,
      eventKey,
      deviceId: device.id,
      deviceUserId,
      result,
      processingMs: Date.now() - started,
    });
    return result;
  }

  const existing = await findLogByEventKeys(
    prisma.deviceAttendanceLog,
    device.id,
    record
  );
  if (existing && !options.reprocess) {
    const dup = { duplicate: true, reason: "eventKey already stored", log: existing };
    logAttendanceEvent({
      source: options.source,
      eventKey,
      deviceId: device.id,
      deviceUserId,
      result: dup,
      processingMs: Date.now() - started,
    });
    return dup;
  }

  const evaluation = await evaluateEvent(device, record, scannedAt);
  const rawPayload = JSON.stringify({
    source: {
      pipeline: options.source || null,
      userSn: record.userSn ?? null,
      deviceUserId: record.deviceUserId,
      recordTime: scannedAt.toISOString(),
      ip: record.ip ?? null,
    },
    evaluation: evaluation.snapshot,
  });

  if (options.reprocess && existing) {
    return reprocessExisting(existing, evaluation, rawPayload, options.userId);
  }

  let createdLog;
  try {
    createdLog = await prisma.deviceAttendanceLog.create({
      data: {
        deviceId: device.id,
        memberId: evaluation.memberId,
        memberBiometricId: evaluation.memberBiometricId,
        deviceLogId: null,
        deviceUserId: String(record.deviceUserId),
        eventKey,
        scannedAt,
        decision: evaluation.decision,
        attendanceCreated: false,
        denialReason: evaluation.denialReason,
        rawPayload,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      const raced = await findLogByEventKeys(
        prisma.deviceAttendanceLog,
        device.id,
        record
      );
      if (raced) {
        const dup = { duplicate: true, reason: "eventKey unique constraint", log: raced };
        logAttendanceEvent({
          source: options.source,
          eventKey,
          deviceId: device.id,
          deviceUserId,
          result: dup,
          processingMs: Date.now() - started,
        });
        return dup;
      }
    }
    throw error;
  }

  let attendanceCreated = false;
  let voice = null;
  // Post-hoc voice only. Local device "Thank You" may already have played;
  // this cannot provide synchronous pre-verification or suppress it.
  const playVoice = options.playVoice ?? playStaffAuthorizationVoice;
  if (evaluation.decision === "ALLOWED") {
    attendanceCreated = await createDailyAttendance(prisma, {
      memberId: evaluation.memberId,
      membershipId: evaluation.membership.id,
      deviceId: device.id,
      scannedAt,
    });
    if (attendanceCreated) {
      createdLog = await prisma.deviceAttendanceLog.update({
        where: { id: createdLog.id },
        data: { attendanceCreated: true },
      });
      // First accepted punch of the day only — do not replay ALLOWED voice on later same-day eventKeys.
      voice = await playVoice({
        device,
        decision: "ALLOWED",
        reason: null,
        eventKey,
      });
    } else {
      voice = { played: false, skipped: true, reason: "DAILY_ATTENDANCE_ALREADY_RECORDED" };
    }
  } else {
    // DENIED prompts are never suppressed.
    voice = await playVoice({
      device,
      decision: "DENIED",
      reason: evaluation.denialReason,
      eventKey,
    });
  }
  const result = {
    duplicate: false,
    kind: "member",
    log: { ...createdLog, attendanceCreated },
    decision: createdLog.decision,
    denialReason: createdLog.denialReason,
    attendanceCreated,
    voice,
  };
  logAttendanceEvent({
    source: options.source,
    eventKey,
    deviceId: device.id,
    deviceUserId,
    result,
    processingMs: Date.now() - started,
  });
  return result;
}

/**
 * Find a stored punch by canonical or legacy eventKey (RT/poll + pre-RT rows).
 * @param {{ findUnique: Function }} model
 * @param {string} deviceId
 * @param {object} record
 */
async function findLogByEventKeys(model, deviceId, record) {
  for (const key of eventKeysForRecord(deviceId, record)) {
    const row = await model.findUnique({ where: { eventKey: key } });
    if (row) return row;
  }
  return null;
}

function logAttendanceEvent({ source, eventKey, deviceId, deviceUserId, result, processingMs }) {
  const voice = result?.voice ?? null;
  console.info(
    "[attendance-event]",
    JSON.stringify({
      eventKey,
      deviceId,
      deviceUserId,
      source: source || null,
      outcome: result?.duplicate
        ? "DUPLICATE"
        : result?.decision || result?.outcome || null,
      duplicate: Boolean(result?.duplicate),
      processingMs,
      voice: voice
        ? {
            voiceIndex: voice.voiceIndex ?? null,
            ok: voice.ok ?? null,
            error: voice.error ?? null,
          }
        : null,
    })
  );
}

/**
 * Member authorization for one punch.
 * Member model has no RecordStatus — "active member" means:
 * active MemberBiometric + authorizationStatus not DISABLED + existing member row +
 * branch match + chooseMembership OK
 * (ACTIVE membership in date range with balance 0 via MembershipPayment sums).
 *
 * authorizationStatus (ENABLED|DISABLED, Prisma default ENABLED) is distinct from
 * MemberBiometric.status (RecordStatus ACTIVE|INACTIVE → BIOMETRIC_INACTIVE).
 * Missing/null authorizationStatus is treated as ENABLED to match @default(ENABLED).
 */
export async function evaluateEvent(device, record, scannedAt) {
  const deviceUserId = String(record.deviceUserId ?? "").trim();
  if (device.status !== "ACTIVE") {
    return deny("DEVICE_INACTIVE");
  }

  const registration = await prisma.memberBiometric.findUnique({
    where: { deviceId_deviceUserId: { deviceId: device.id, deviceUserId } },
    include: { member: { include: memberInclude } },
  });
  if (!registration) return deny("BIOMETRIC_NOT_REGISTERED");

  const openLifecycleJobs = await prisma.biometricLifecycleJob.findMany({
    where: {
      memberBiometricId: registration.id,
      status: { in: [...OPEN_LIFECYCLE_JOB_STATUSES] },
    },
    select: { id: true, type: true, status: true },
  });

  const gates = evaluateBiometricAttendanceGates({
    registration,
    openLifecycleJobs,
  });
  if (!gates.allowed) {
    return deny(gates.denialReason, registration);
  }

  if (!registration.member) return deny("MEMBER_NOT_FOUND", registration);
  if (
    !device.branchId ||
    !registration.member.branchId ||
    registration.member.branchId !== device.branchId
  ) {
    return deny("MEMBER_BRANCH_MISMATCH", registration);
  }

  const chosen = chooseMembership(registration.member.memberships, scannedAt);
  if (chosen.denialReason) {
    return deny(chosen.denialReason, registration, chosen);
  }

  return {
    decision: "ALLOWED",
    denialReason: null,
    memberId: registration.memberId,
    memberBiometricId: registration.id,
    membership: chosen.membership,
    snapshot: snapshot(registration, chosen),
  };
}

async function reprocessExisting(existing, evaluation, rawPayload, userId) {
  if (existing.decision === "ALLOWED" && existing.attendanceCreated) {
    return { duplicate: false, skipped: true, log: existing, decision: existing.decision };
  }

  let attendanceCreated = existing.attendanceCreated;
  if (evaluation.decision === "ALLOWED" && !attendanceCreated) {
    attendanceCreated = await createDailyAttendance(prisma, {
      memberId: evaluation.memberId,
      membershipId: evaluation.membership.id,
      deviceId: existing.deviceId,
      scannedAt: existing.scannedAt,
    });
  }
  const log = await prisma.deviceAttendanceLog.update({
    where: { id: existing.id },
    data: {
      memberId: evaluation.memberId,
      memberBiometricId: evaluation.memberBiometricId,
      decision: evaluation.decision,
      denialReason: evaluation.denialReason,
      attendanceCreated,
      rawPayload,
      reprocessedAt: new Date(),
      reprocessedByUserId: userId ?? null,
    },
  });
  return { duplicate: false, reprocessed: true, log, decision: log.decision };
}

async function createDailyAttendance(tx, input) {
  try {
    await tx.memberAttendance.create({
      data: {
        memberId: input.memberId,
        membershipId: input.membershipId,
        deviceId: input.deviceId,
        attendanceDate: attendanceDateValue(input.scannedAt),
        firstScanAt: input.scannedAt,
      },
    });
    return true;
  } catch (error) {
    if (error.code === "P2002") return false;
    throw error;
  }
}

function deny(denialReason, registration = null, chosen = null) {
  return {
    decision: "DENIED",
    denialReason,
    memberId: registration?.memberId ?? null,
    memberBiometricId: registration?.id ?? null,
    membership: chosen?.membership ?? null,
    snapshot: snapshot(registration, chosen),
  };
}

function snapshot(registration, chosen) {
  const membership = chosen?.membership;
  const totalCents = membership ? moneyCents(membership.totalAmount) : 0;
  const paidCents = membership ? sumPaymentCents(membership.payments) : 0;
  return {
    memberId: registration?.memberId ?? null,
    memberBiometricId: registration?.id ?? null,
    membershipId: membership?.id ?? null,
    membershipStatus: membership?.status ?? null,
    totalAmount: totalCents / 100,
    totalPaid: paidCents / 100,
    balance: Math.max(totalCents - paidCents, 0) / 100,
    denialReason: chosen?.denialReason ?? null,
  };
}
