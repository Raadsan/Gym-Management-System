import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { prisma } from "../../../lib/prisma.js";
import { chooseMembership } from "../attendance/attendance.helpers.js";
import { resolveMemberOverallBiometricStatus } from "../device-authorization/biometric-status.helper.js";
import { OPEN_RENEW_RESTORE_STATUSES } from "../lifecycle/lifecycle.auth-hold.js";
import { loadDatabaseDeviceUserIds } from "./enrollment.blocked-ids.js";
import { allocateDeviceUserId } from "./enrollment.ids.js";
import {
  evaluateEnrollmentAffordance,
  enrollmentBlockMessage,
} from "./enrollment-affordance.helper.js";
import {
  enrollFingerprintViaAdms,
  shouldUseAdmsEnrollment,
} from "./enrollment.adms.js";
import {
  claimEnrollmentSession,
  releaseEnrollmentSession,
} from "./enrollment.lock.js";
import {
  enrollTimeoutSeconds,
  httpError,
  isSdkWorkerAvailable,
  runEnrollmentWorker,
  withSdkDevice,
  workerError,
} from "./enrollment.runtime.js";

const sessions = new Map();

const denialMessage = {
  MEMBERSHIP_NOT_FOUND: "This member has no membership",
  MEMBERSHIP_PENDING: "The membership is not active",
  MEMBERSHIP_SUSPENDED: "The membership is suspended",
  MEMBERSHIP_CANCELLED: "The membership is cancelled",
  MEMBERSHIP_NOT_STARTED: "The membership has not started",
  MEMBERSHIP_EXPIRED: "The membership is expired",
  PAYMENT_INCOMPLETE: "The membership payment is not complete",
  MEMBER_BRANCH_MISMATCH: "The member and device belong to different branches",
};

function assertBranch(access, branchId) {
  if (!access?.branchIds) return;
  if (!access.branchIds.includes(branchId)) {
    throw httpError("You cannot enroll fingerprints for this branch", 403);
  }
}

function publicSession(session) {
  return {
    sessionId: session.id,
    memberId: session.memberId,
    deviceId: session.deviceId,
    state: session.state,
    message: session.message,
    deviceUserId: session.deviceUserId,
    fingerIndex: session.fingerIndex,
    enrolledAt: session.enrolledAt,
    error: session.error,
  };
}

export function getEnrollmentSession(sessionId, access) {
  const session = sessions.get(sessionId);
  if (!session) throw httpError("Enrollment session not found", 404);
  if (session.branchId) assertBranch(access, session.branchId);
  return publicSession(session);
}

export async function getMemberEnrollment(memberId, access) {
  const member = await prisma.member.findUnique({
    where: { id: memberId },
    select: {
      id: true,
      branchId: true,
      fullName: true,
      memberCode: true,
      memberships: {
        include: { payments: { select: { amount: true } } },
      },
      biometrics: {
        include: { device: { select: { id: true, name: true, branchId: true } } },
      },
    },
  });
  if (!member) throw httpError("Member not found", 404);
  assertBranch(access, member.branchId);
  const activeRow =
    member.biometrics.find((b) => b.status === "ACTIVE") ??
    member.biometrics[0] ??
    null;
  const bio = resolveMemberOverallBiometricStatus({
    memberships: member.memberships,
    biometrics: member.biometrics,
  });
  const templateRemoved =
    String(activeRow?.deviceTemplateState || "") === "REMOVED";
  const restoreHold = activeRow?.restoreRequiredUntilVerified === true;
  // Do not report enrolled=true merely from enrollmentStatus when template is
  // REMOVED or restore is required (UI must not offer "already enrolled").
  const enrolledForUi =
    bio.biometricStatus === "ENROLLED" &&
    !templateRemoved &&
    !restoreHold &&
    bio.authorizationStatus === "ENABLED";

  const openLifecycleJobs = await prisma.biometricLifecycleJob.findMany({
    where: {
      memberId: member.id,
      status: { in: [...OPEN_RENEW_RESTORE_STATUSES] },
    },
    select: { id: true, type: true, status: true, memberBiometricId: true },
  });
  const affordance = evaluateEnrollmentAffordance({
    membershipEligible: Boolean(bio.authorized),
    biometricStatus: bio.biometricStatus,
    biometrics: member.biometrics,
    openLifecycleJobs,
  });

  return {
    memberId: member.id,
    memberCode: member.memberCode,
    fullName: member.fullName,
    enrolled: enrolledForUi,
    enrollmentStatus: bio.enrollmentStatus,
    authorizationStatus: bio.authorizationStatus,
    biometricStatus: bio.biometricStatus,
    deviceTemplateState: activeRow?.deviceTemplateState ?? null,
    restoreRequiredUntilVerified: Boolean(restoreHold || templateRemoved),
    canEnrollFingerprint: affordance.canEnroll,
    enrollmentBlockReason: affordance.reason,
    deviceUserId: activeRow?.deviceUserId ?? null,
    enrolledAt: activeRow?.enrolledAt ?? null,
    status: activeRow?.status ?? null,
    device: activeRow
      ? { id: activeRow.device.id, name: activeRow.device.name }
      : null,
  };
}

async function loadEligibleMember(memberId, deviceId, access) {
  const member = await prisma.member.findUnique({
    where: { id: memberId },
    include: {
      memberships: { include: { payments: { select: { amount: true } } } },
      biometrics: true,
    },
  });
  if (!member) throw httpError("Member not found", 404);
  assertBranch(access, member.branchId);

  const decision = chooseMembership(member.memberships, new Date());
  if (decision.denialReason) {
    throw httpError(denialMessage[decision.denialReason] || "This member cannot enroll a fingerprint", 400);
  }

  // COM enroll needs LAN IP; connectionMode may be ADMS (cloud lifecycle) or TCP.
  const devices = await prisma.biometricDevice.findMany({
    where: {
      branchId: member.branchId,
      status: "ACTIVE",
      ipAddress: { not: null },
      connectionMode: { in: ["TCP", "ADMS"] },
      ...(deviceId ? { id: deviceId } : {}),
    },
  });
  if (deviceId && devices.length === 0) throw httpError("Device not found for this member", 404);
  if (devices.length === 0) throw httpError("No active fingerprint device is configured for this branch", 400);
  if (devices.length > 1) throw httpError("More than one fingerprint device is active. Choose a device.", 400);
  const device = devices[0];
  assertBranch(access, device.branchId);
  if (!device.ipAddress || !device.port) throw httpError("The fingerprint device has no address", 400);

  const openLifecycleJobs = await prisma.biometricLifecycleJob.findMany({
    where: {
      memberId: member.id,
      status: { in: [...OPEN_RENEW_RESTORE_STATUSES] },
    },
    select: { id: true, type: true, status: true, memberBiometricId: true },
  });
  const bio = resolveMemberOverallBiometricStatus({
    memberships: member.memberships,
    biometrics: member.biometrics,
  });
  const affordance = evaluateEnrollmentAffordance({
    membershipEligible: decision.denialReason == null,
    biometricStatus: bio.biometricStatus,
    biometrics: member.biometrics,
    openLifecycleJobs,
  });
  if (!affordance.canEnroll) {
    const status =
      affordance.reason === "MAPPING_EXISTS" ||
      affordance.reason === "ALREADY_VERIFIED_ENROLLED" ||
      affordance.reason === "MAPPING_UNKNOWN_DEVICE_STATE" ||
      affordance.reason === "RESTORE_HOLD" ||
      affordance.reason === "TEMPLATE_REMOVED"
        ? 409
        : 400;
    throw httpError(enrollmentBlockMessage(affordance.reason), status);
  }

  const existing = member.biometrics.find((row) => row.deviceId === device.id);
  if (existing) throw httpError("Fingerprint already enrolled for this member", 409);

  return { member, device };
}

export function startEnrollment(body, access) {
  const session = {
    id: randomUUID(),
    memberId: body.memberId,
    deviceId: body.deviceId ?? null,
    branchId: null,
    state: "connecting",
    message: "Connecting to the fingerprint device",
    deviceUserId: null,
    fingerIndex: 0,
    enrolledAt: null,
    error: null,
    cancelFile: path.join(os.tmpdir(), `gym-enroll-${randomUUID()}.cancel`),
  };
  if (!claimEnrollmentSession(session.id)) {
    throw httpError("Fingerprint enrollment is already running", 409);
  }
  sessions.set(session.id, session);
  void executeEnrollment(session, access).finally(() => {
    releaseEnrollmentSession(session.id);
    fs.rm(session.cancelFile, { force: true }, () => undefined);
  });
  return publicSession(session);
}

export function cancelEnrollment(sessionId, access) {
  const session = sessions.get(sessionId);
  if (!session) throw httpError("Enrollment session not found", 404);
  if (session.branchId) assertBranch(access, session.branchId);
  if (session.state === "completed" || session.state === "failed" || session.state === "cancelled") {
    return publicSession(session);
  }
  fs.writeFileSync(session.cancelFile, "cancel");
  session.state = "cancelled";
  session.message = "Enrollment cancelled";
  return publicSession(session);
}

async function executeEnrollment(session, access) {
  try {
    const { member, device } = await loadEligibleMember(session.memberId, session.deviceId, access);
    session.branchId = member.branchId;
    session.deviceId = device.id;
    const databaseIds = await loadDatabaseDeviceUserIds(device.id);

    const useAdms =
      shouldUseAdmsEnrollment(device, process.env) || !isSdkWorkerAvailable();

    let result;
    if (useAdms) {
      // Production / VPS: remote ENROLL_FP over ADMS (no COM).
      const freshDevice = await prisma.biometricDevice.findUnique({
        where: { id: device.id },
      });
      const deviceUserId = allocateDeviceUserId([], databaseIds);
      if (!deviceUserId) throw httpError("No free device user ID is available", 409);
      result = await enrollFingerprintViaAdms({
        device: freshDevice || device,
        member,
        deviceUserId,
        fingerIndex: 0,
        session,
        onProgress: (progress) => applyProgress(session, progress),
        env: process.env,
      });
    } else {
      result = await withSdkDevice(async () => {
        const listed = await runEnrollmentWorker(
          { action: "list", ip: device.ipAddress, port: device.port, timeoutSeconds: 20 },
          (progress) => applyProgress(session, progress),
          null
        );
        if (!listed.ok) throw workerError(listed);
        const deviceIds = String(listed.userIds ?? "")
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean);
        const deviceUserId = allocateDeviceUserId(deviceIds, databaseIds);
        if (!deviceUserId) throw httpError("No free device user ID is available", 409);
        session.state = "waiting_for_finger";
        session.message = "Please place your thumb on the ZKTeco fingerprint scanner.";
        return runEnrollmentWorker(
          {
            action: "enroll",
            ip: device.ipAddress,
            port: device.port,
            userId: deviceUserId,
            name: member.fullName.replace(/[\r\n\t]/g, " ").trim() || member.memberCode,
            fingerIndex: 0,
            timeoutSeconds: enrollTimeoutSeconds(),
          },
          (progress) => applyProgress(session, progress),
          session.cancelFile
        );
      });
    }

    if (!result.ok) throw workerError(result);
    if (!result.templateLength || result.templateLength <= 0) {
      throw httpError("The fingerprint template was not verified", 502);
    }

    // Worker already confirmed the template is present on-device (templateLength).
    // Mark ON_DEVICE so display + membership sync do not treat this as UNKNOWN
    // and immediately force DISABLED (BIOMETRIC_TEMPLATE_UNVERIFIED).
    // Authorization still follows membership validity (expired/unpaid stay DISABLED).
    const initialAuth = resolveMemberOverallBiometricStatus({
      memberships: member.memberships,
      biometrics: [
        {
          status: "ACTIVE",
          enrollmentStatus: "ENROLLED",
          deviceTemplateState: "ON_DEVICE",
        },
      ],
    });

    const saved = await prisma.memberBiometric.create({
      data: {
        memberId: member.id,
        deviceId: device.id,
        deviceUserId: String(result.deviceUserId),
        status: "ACTIVE",
        enrollmentStatus: "ENROLLED",
        authorizationStatus: initialAuth.authorizationStatus,
        deviceTemplateState: "ON_DEVICE",
      },
    }).catch((error) => {
      const failed = httpError(
        `The fingerprint is on device user ${result.deviceUserId}, but it could not be linked to the member. No other device user was changed.`,
        500
      );
      failed.cause = error;
      throw failed;
    });

    try {
      const { syncMemberDeviceUsers } = await import(
        "../device-authorization/device-authorization.service.js"
      );
      await syncMemberDeviceUsers(member.id, {
        reason: "fingerprint_enrolled",
        apply: true,
      });
    } catch (syncError) {
      console.error(
        "[enrollment] post-enroll authorization sync failed:",
        syncError instanceof Error ? syncError.message : syncError
      );
    }

    // COM auto-backup (verified template) — skip when ADMS-only (no SDK on VPS).
    let backupResult = null;
    if (result.mode !== "ADMS" && isSdkWorkerAvailable()) {
      try {
        const { tryCaptureVerifiedBackupAfterEnrollment } = await import(
          "../lifecycle/lifecycle.auto-backup.js"
        );
        backupResult = await tryCaptureVerifiedBackupAfterEnrollment(
          prisma,
          saved.id,
          process.env
        );
      } catch (backupError) {
        console.error(
          "[enrollment] post-enroll auto-backup failed:",
          backupError instanceof Error ? backupError.message : backupError
        );
      }

      if (backupResult?.reason === "DUPLICATE_FINGERPRINT_TEMPLATE") {
        const conflictCode = backupResult.conflictMemberCode || "another member";
        try {
          await withSdkDevice(async () =>
            runEnrollmentWorker(
              {
                action: "delete-user",
                ip: device.ipAddress,
                port: device.port,
                userId: String(saved.deviceUserId),
                confirmDelete: true,
                timeoutSeconds: 30,
              },
              () => {},
              null
            )
          );
        } catch (rollbackError) {
          console.error(
            "[enrollment] duplicate-finger device rollback failed:",
            rollbackError instanceof Error ? rollbackError.message : rollbackError
          );
        }
        try {
          await prisma.memberBiometric.delete({ where: { id: saved.id } });
        } catch (dbRollbackError) {
          console.error(
            "[enrollment] duplicate-finger DB rollback failed:",
            dbRollbackError instanceof Error ? dbRollbackError.message : dbRollbackError
          );
        }
        throw httpError(
          `This fingerprint is already enrolled for ${conflictCode}. Each member must use a different finger. K40 cannot identify two members with the same fingerprint.`,
          409
        );
      }
    } else if (result.mode === "ADMS") {
      try {
        const { ensureProductionAllowlistEntry } = await import(
          "../lifecycle/lifecycle.hardware-allowlist.js"
        );
        ensureProductionAllowlistEntry(
          {
            deviceId: device.id,
            ip: device.ipAddress || "0.0.0.0",
            serial: device.serialNumber,
            port: device.port || 4370,
            memberId: member.id,
            mappingId: saved.id,
            memberCode: member.memberCode,
            pin: saved.deviceUserId,
            fingerIndexes: [0],
          },
          process.env
        );
      } catch (allowErr) {
        console.warn(
          "[enrollment] ADMS auto-allowlist failed:",
          allowErr instanceof Error ? allowErr.message : allowErr
        );
      }
      console.info(
        "[enrollment]",
        JSON.stringify({
          event: "adms_enroll_completed",
          memberBiometricId: saved.id,
          deviceUserId: saved.deviceUserId,
          note: "ADMS enroll: allowlist updated; expire can delete via ADMS without COM backup",
        })
      );
    }

    session.state = "completed";
    session.deviceUserId = saved.deviceUserId;
    session.enrolledAt = saved.enrolledAt;
    session.message =
      result.mode === "ADMS"
        ? "Fingerprint Enrolled Successfully (ADMS). Place finger on the K40 if prompted."
        : "Fingerprint Enrolled Successfully";
    session.error = null;
  } catch (error) {
    if (session.state !== "cancelled") session.state = "failed";
    session.error = error.message || "Fingerprint enrollment failed";
    session.message = session.error;
  }
}

function applyProgress(session, progress) {
  if (session.state === "cancelled" || session.state === "completed" || session.state === "failed") return;
  if (progress === "waiting_for_finger") {
    session.state = "waiting_for_finger";
    session.message = "Please place your thumb on the ZKTeco fingerprint scanner.";
    return;
  }
  if (progress === "processing") {
    session.state = "processing";
    session.message = "Checking the saved fingerprint";
    return;
  }
  session.state = "connecting";
  session.message = "Connecting to the fingerprint device";
}
