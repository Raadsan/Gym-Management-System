import { prisma } from "../../../lib/prisma.js";
import { chooseMembership } from "../attendance/attendance.helpers.js";

const memberInclude = {
  memberships: { include: { payments: true, plan: { select: { id: true, name: true } } } },
  branch: { select: { id: true, branchName: true, branchCode: true } },
};

/**
 * Pure member presence decision from already-loaded rows (no DB).
 * Reuses chooseMembership / membership payment rules from attendance helpers.
 */
export function resolveMemberDeviceAuthorization({ device, registration, at = new Date() }) {
  if (!device || device.status !== "ACTIVE") {
    return {
      personType: "MEMBER",
      personId: registration?.memberId ?? null,
      mappingId: registration?.id ?? null,
      deviceUserId: registration ? String(registration.deviceUserId) : null,
      authorized: false,
      reason: "DEVICE_INACTIVE",
    };
  }
  if (!registration) {
    return {
      personType: "UNKNOWN",
      personId: null,
      mappingId: null,
      deviceUserId: null,
      authorized: false,
      reason: "BIOMETRIC_NOT_REGISTERED",
    };
  }
  if (registration.status !== "ACTIVE") {
    return {
      personType: "MEMBER",
      personId: registration.memberId,
      mappingId: registration.id,
      deviceUserId: String(registration.deviceUserId),
      authorized: false,
      reason: "BIOMETRIC_INACTIVE",
    };
  }
  // Do not authorize members whose DB enrollment says no template exists.
  // Does not probe the physical device and does not create/restore templates.
  if (registration.enrollmentStatus === "NOT_ENROLLED") {
    return {
      personType: "MEMBER",
      personId: registration.memberId,
      mappingId: registration.id,
      deviceUserId: String(registration.deviceUserId),
      authorized: false,
      reason: "BIOMETRIC_NOT_REGISTERED",
    };
  }
  // Fail closed: restore-hold, REMOVED, or unverified (UNKNOWN/null) device
  // state never authorize from membership validity alone.
  if (registration.restoreRequiredUntilVerified === true) {
    return {
      personType: "MEMBER",
      personId: registration.memberId,
      mappingId: registration.id,
      deviceUserId: String(registration.deviceUserId),
      authorized: false,
      reason: "BIOMETRIC_RESTORE_REQUIRED",
    };
  }
  if (String(registration.deviceTemplateState || "") === "REMOVED") {
    return {
      personType: "MEMBER",
      personId: registration.memberId,
      mappingId: registration.id,
      deviceUserId: String(registration.deviceUserId),
      authorized: false,
      reason: "DEVICE_TEMPLATE_REMOVED",
    };
  }
  {
    const state = String(registration.deviceTemplateState || "");
    if (state !== "ON_DEVICE" && state !== "PRESENT") {
      return {
        personType: "MEMBER",
        personId: registration.memberId,
        mappingId: registration.id,
        deviceUserId: String(registration.deviceUserId),
        authorized: false,
        reason: "BIOMETRIC_TEMPLATE_UNVERIFIED",
      };
    }
  }
  if (!registration.member) {
    return {
      personType: "MEMBER",
      personId: registration.memberId,
      mappingId: registration.id,
      deviceUserId: String(registration.deviceUserId),
      authorized: false,
      reason: "MEMBER_NOT_FOUND",
    };
  }
  if (
    !device.branchId ||
    !registration.member.branchId ||
    registration.member.branchId !== device.branchId
  ) {
    return {
      personType: "MEMBER",
      personId: registration.memberId,
      mappingId: registration.id,
      deviceUserId: String(registration.deviceUserId),
      authorized: false,
      reason: "MEMBER_BRANCH_MISMATCH",
    };
  }

  const chosen = chooseMembership(registration.member.memberships, at);
  if (chosen.denialReason) {
    return {
      personType: "MEMBER",
      personId: registration.memberId,
      mappingId: registration.id,
      deviceUserId: String(registration.deviceUserId),
      authorized: false,
      reason: chosen.denialReason,
    };
  }

  return {
    personType: "MEMBER",
    personId: registration.memberId,
    mappingId: registration.id,
    deviceUserId: String(registration.deviceUserId),
    authorized: true,
    reason: null,
  };
}

/**
 * Pure staff presence decision — same rules as trainers (no role permission gate).
 */
export function resolveStaffDeviceAuthorization({ device, mapping }) {
  if (!device || device.status !== "ACTIVE") {
    return {
      personType: "STAFF",
      personId: mapping?.userId ?? null,
      mappingId: mapping?.id ?? null,
      deviceUserId: mapping ? String(mapping.deviceUserId) : null,
      authorized: false,
      reason: "DEVICE_INACTIVE",
    };
  }
  if (!mapping) {
    return {
      personType: "UNKNOWN",
      personId: null,
      mappingId: null,
      deviceUserId: null,
      authorized: false,
      reason: "BIOMETRIC_NOT_REGISTERED",
    };
  }
  if (
    mapping.status !== "ACTIVE" ||
    (mapping.authorizationStatus ?? "ENABLED") === "DISABLED" ||
    mapping.deviceTemplateState === "REMOVED" ||
    mapping.restoreRequiredUntilVerified === true
  ) {
    return {
      personType: "STAFF",
      personId: mapping.userId,
      mappingId: mapping.id,
      deviceUserId: String(mapping.deviceUserId),
      authorized: false,
      reason: "BIOMETRIC_INACTIVE",
    };
  }
  if (!mapping.user || mapping.user.status !== "ACTIVE") {
    return {
      personType: "STAFF",
      personId: mapping.userId,
      mappingId: mapping.id,
      deviceUserId: String(mapping.deviceUserId),
      authorized: false,
      reason: "USER_INACTIVE",
    };
  }
  return {
    personType: "STAFF",
    personId: mapping.userId,
    mappingId: mapping.id,
    deviceUserId: String(mapping.deviceUserId),
    authorized: true,
    reason: null,
  };
}

/**
 * Evaluate one device user id against DB mappings (staff first, then member).
 */
export async function evaluateDeviceUserAuthorization(device, deviceUserId, at = new Date()) {
  const id = String(deviceUserId ?? "").trim();
  if (!id) {
    return {
      personType: "UNKNOWN",
      personId: null,
      mappingId: null,
      deviceUserId: null,
      authorized: false,
      reason: "BIOMETRIC_NOT_REGISTERED",
    };
  }

  const staffMapping = await prisma.userBiometric.findUnique({
    where: { deviceId_deviceUserId: { deviceId: device.id, deviceUserId: id } },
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
  if (staffMapping) {
    return resolveStaffDeviceAuthorization({
      device,
      mapping: staffMapping,
    });
  }

  const memberRegistration = await prisma.memberBiometric.findUnique({
    where: { deviceId_deviceUserId: { deviceId: device.id, deviceUserId: id } },
    include: { member: { include: memberInclude } },
  });
  if (memberRegistration) {
    return resolveMemberDeviceAuthorization({
      device,
      registration: memberRegistration,
      at,
    });
  }

  return {
    personType: "UNKNOWN",
    personId: null,
    mappingId: null,
    deviceUserId: id,
    authorized: false,
    reason: "BIOMETRIC_NOT_REGISTERED",
  };
}
