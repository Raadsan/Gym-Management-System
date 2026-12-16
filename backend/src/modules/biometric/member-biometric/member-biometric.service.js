import { prisma } from "../../../lib/prisma.js";
import { deviceConnection } from "../device.connection.js";
import { resolveMemberOverallBiometricStatus } from "../device-authorization/biometric-status.helper.js";

const registrationInclude = {
  member: {
    select: {
      id: true,
      memberCode: true,
      fullName: true,
      phone: true,
      gender: true,
      branchId: true,
      branch: { select: { id: true, branchName: true, branchCode: true } },
    },
  },
  device: {
    select: {
      id: true,
      name: true,
      serialNumber: true,
      deviceModel: true,
      ipAddress: true,
      port: true,
      connectionMode: true,
      connectionStatus: true,
      status: true,
      branchId: true,
      branch: { select: { id: true, branchName: true, branchCode: true } },
    },
  },
};

function httpError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function assertBranchAccess(access, branchId) {
  if (!access?.branchIds) return;
  if (!access.branchIds.includes(branchId)) {
    throw httpError("You cannot manage biometric registrations for this branch", 403);
  }
}

function branchWhere(access) {
  return access?.branchIds ? { in: access.branchIds } : undefined;
}

async function verifyDeviceUserId(device, deviceUserId) {
  if (device.connectionMode !== "TCP") {
    return {
      verified: false,
      note: "ADMS devices cannot be checked with the TCP user list. The entered device user ID was saved without a live template check.",
    };
  }
  if (!device.ipAddress || !device.port) {
    throw httpError("This TCP device has no address", 400);
  }
  const listed = await deviceConnection.listStoredDeviceUsers({
    ip: device.ipAddress,
    port: device.port,
    timeout: Number(process.env.ZK_DEVICE_TIMEOUT || 10000),
    inport: Number(process.env.ZK_DEVICE_INPORT || 4000),
  });
  const match = listed.users.some((user) => user.userId === deviceUserId);
  if (!match) {
    throw httpError(
      `Device user ID ${deviceUserId} was not found on ${device.name}. Choose an ID returned by the device.`,
      400
    );
  }
  await prisma.biometricDevice.update({
    where: { id: device.id },
    data: { connectionStatus: "ONLINE", lastSeenAt: new Date(listed.retrievedAt) },
  });
  return { verified: true, users: listed.users, note: null };
}

export async function listAvailableMembers(query, access) {
  assertBranchAccess(access, query.branchId);
  const device = await prisma.biometricDevice.findUnique({
    where: { id: query.deviceId },
    select: { id: true, branchId: true },
  });
  if (!device) throw httpError("Device not found", 404);
  assertBranchAccess(access, device.branchId);
  if (device.branchId !== query.branchId) {
    throw httpError("The device does not belong to the selected branch", 400);
  }

  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  const where = {
    branchId: query.branchId,
    biometrics: { none: { deviceId: query.deviceId } },
  };
  if (query.search?.trim()) {
    const q = query.search.trim();
    where.OR = [
      { fullName: { contains: q } },
      { memberCode: { contains: q } },
      { phone: { contains: q } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.member.count({ where }),
    prisma.member.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        memberCode: true,
        fullName: true,
        phone: true,
        gender: true,
        branchId: true,
      },
    }),
  ]);

  return {
    items: rows,
    meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  };
}

export async function listAvailableDevices(query, access) {
  if (query.branchId) assertBranchAccess(access, query.branchId);
  const where = { status: "ACTIVE" };
  if (query.branchId) where.branchId = query.branchId;
  else if (branchWhere(access)) where.branchId = branchWhere(access);

  return prisma.biometricDevice.findMany({
    where,
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      serialNumber: true,
      deviceModel: true,
      branchId: true,
      connectionMode: true,
      connectionStatus: true,
      ipAddress: true,
      port: true,
      branch: { select: { id: true, branchName: true } },
    },
  });
}

export async function registrationStats(access) {
  const where = branchWhere(access)
    ? { member: { branchId: branchWhere(access) } }
    : {};
  const [total, active, inactive, members] = await Promise.all([
    prisma.memberBiometric.count({ where }),
    prisma.memberBiometric.count({ where: { ...where, status: "ACTIVE" } }),
    prisma.memberBiometric.count({ where: { ...where, status: "INACTIVE" } }),
    prisma.memberBiometric.findMany({
      where,
      distinct: ["memberId"],
      select: { memberId: true },
    }),
  ]);
  return { total, active, inactive, registeredMembers: members.length };
}

export async function listRegistrations(query, access) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 10;
  const where = {};
  if (query.status) where.status = query.status;
  if (query.deviceId) where.deviceId = query.deviceId;
  if (query.branchId) {
    assertBranchAccess(access, query.branchId);
    where.member = { branchId: query.branchId };
  } else if (branchWhere(access)) {
    where.member = { branchId: branchWhere(access) };
  }
  if (query.search?.trim()) {
    const q = query.search.trim();
    where.member = {
      ...(where.member ?? {}),
      OR: [
        { fullName: { contains: q } },
        { memberCode: { contains: q } },
        { phone: { contains: q } },
      ],
    };
  }

  const [total, rows] = await Promise.all([
    prisma.memberBiometric.count({ where }),
    prisma.memberBiometric.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { createdAt: "desc" },
      include: registrationInclude,
    }),
  ]);

  return {
    items: rows,
    meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  };
}

export async function getRegistration(id, access) {
  const row = await prisma.memberBiometric.findUnique({
    where: { id },
    include: registrationInclude,
  });
  if (!row) throw httpError("Biometric registration not found", 404);
  assertBranchAccess(access, row.member.branchId);
  return row;
}

export async function createRegistration(body, access) {
  const [member, device] = await Promise.all([
    prisma.member.findUnique({
      where: { id: body.memberId },
      select: { id: true, branchId: true, fullName: true, memberCode: true },
    }),
    prisma.biometricDevice.findUnique({ where: { id: body.deviceId } }),
  ]);
  if (!member) throw httpError("Member not found", 404);
  if (!device) throw httpError("Device not found", 404);
  assertBranchAccess(access, member.branchId);
  assertBranchAccess(access, device.branchId);
  if (member.branchId !== device.branchId) {
    throw httpError("The member and device must belong to the same branch", 400);
  }
  if (device.status !== "ACTIVE") {
    throw httpError("Inactive devices cannot receive biometric registrations", 400);
  }

  const existingMember = await prisma.memberBiometric.findUnique({
    where: { memberId_deviceId: { memberId: member.id, deviceId: device.id } },
  });
  if (existingMember) {
    throw httpError("This member is already registered on the selected device", 409);
  }
  const existingUser = await prisma.memberBiometric.findUnique({
    where: {
      deviceId_deviceUserId: { deviceId: device.id, deviceUserId: body.deviceUserId },
    },
  });
  if (existingUser) {
    throw httpError("This device user ID is already assigned on the selected device", 409);
  }

  const verification = await verifyDeviceUserId(device, body.deviceUserId);

  const memberWithMemberships = await prisma.member.findUnique({
    where: { id: member.id },
    include: {
      memberships: { include: { payments: { select: { amount: true } } } },
    },
  });
  const initialAuth = resolveMemberOverallBiometricStatus({
    memberships: memberWithMemberships?.memberships ?? [],
    biometrics: [{ status: "ACTIVE", enrollmentStatus: "ENROLLED" }],
  });

  const created = await prisma.memberBiometric.create({
    data: {
      memberId: member.id,
      deviceId: device.id,
      deviceUserId: body.deviceUserId,
      status: "ACTIVE",
      enrollmentStatus: "ENROLLED",
      authorizationStatus: initialAuth.authorizationStatus,
    },
    include: registrationInclude,
  });

  try {
    const { syncMemberDeviceUsers } = await import(
      "../device-authorization/device-authorization.service.js"
    );
    await syncMemberDeviceUsers(member.id, {
      reason: "member_biometric_created",
      apply: true,
    });
  } catch (error) {
    console.error(
      "[member-biometric] initial authorization sync failed:",
      error instanceof Error ? error.message : error
    );
  }

  const refreshed = await prisma.memberBiometric.findUnique({
    where: { id: created.id },
    include: registrationInclude,
  });
  return {
    ...(refreshed ?? created),
    deviceUserVerified: verification.verified,
    verificationNote: verification.note,
  };
}

export async function updateRegistration(id, body, access) {
  const current = await getRegistration(id, access);
  if (body.deviceUserId && body.deviceUserId !== current.deviceUserId) {
    const taken = await prisma.memberBiometric.findUnique({
      where: {
        deviceId_deviceUserId: {
          deviceId: current.deviceId,
          deviceUserId: body.deviceUserId,
        },
      },
    });
    if (taken) {
      throw httpError("This device user ID is already assigned on the selected device", 409);
    }
    await verifyDeviceUserId(current.device, body.deviceUserId);
  }

  const updated = await prisma.memberBiometric.update({
    where: { id },
    data: {
      ...(body.deviceUserId != null ? { deviceUserId: body.deviceUserId } : {}),
      ...(body.status != null ? { status: body.status } : {}),
    },
    include: registrationInclude,
  });
  if (body.status != null || body.deviceUserId != null) {
    const {
      requestDeviceAuthorizationReconcile,
      syncMemberDeviceUsers,
    } = await import("../device-authorization/device-authorization.service.js");
    requestDeviceAuthorizationReconcile(updated.deviceId, "member_biometric_updated");
    try {
      await syncMemberDeviceUsers(updated.memberId, {
        reason: "member_biometric_updated",
        apply: true,
      });
    } catch (error) {
      console.error(
        "[member-biometric] update sync failed:",
        error instanceof Error ? error.message : error
      );
    }
  }
  return (
    (await prisma.memberBiometric.findUnique({
      where: { id: updated.id },
      include: registrationInclude,
    })) ?? updated
  );
}

export async function changeRegistrationStatus(id, status, access) {
  await getRegistration(id, access);
  const updated = await prisma.memberBiometric.update({
    where: { id },
    data: { status },
    include: registrationInclude,
  });
  const {
    requestDeviceAuthorizationReconcile,
    syncMemberDeviceUsers,
  } = await import("../device-authorization/device-authorization.service.js");
  requestDeviceAuthorizationReconcile(updated.deviceId, "member_biometric_status");
  try {
    await syncMemberDeviceUsers(updated.memberId, {
      reason: "member_biometric_status",
      apply: true,
    });
  } catch (error) {
    console.error(
      "[member-biometric] status sync failed:",
      error instanceof Error ? error.message : error
    );
  }
  return (
    (await prisma.memberBiometric.findUnique({
      where: { id: updated.id },
      include: registrationInclude,
    })) ?? updated
  );
}

export async function deleteRegistration(id, access) {
  const current = await getRegistration(id, access);
  const logs = await prisma.deviceAttendanceLog.count({
    where: { memberBiometricId: id },
  });
  if (logs > 0) {
    throw httpError(
      "This registration has attendance history. Deactivate it instead of deleting it.",
      400
    );
  }
  await prisma.memberBiometric.delete({ where: { id: current.id } });
  return { message: "Biometric registration deleted" };
}

export async function listDeviceUsers(deviceId, access) {
  const device = await prisma.biometricDevice.findUnique({ where: { id: deviceId } });
  if (!device) throw httpError("Device not found", 404);
  assertBranchAccess(access, device.branchId);
  if (device.status !== "ACTIVE") throw httpError("Inactive devices cannot be contacted", 400);
  if (device.connectionMode !== "TCP") {
    return {
      verified: false,
      users: [],
      note: "ADMS devices do not expose a TCP user list. Enter the device user ID manually.",
    };
  }
  const listed = await deviceConnection.listStoredDeviceUsers({
    ip: device.ipAddress,
    port: device.port,
    timeout: Number(process.env.ZK_DEVICE_TIMEOUT || 10000),
    inport: Number(process.env.ZK_DEVICE_INPORT || 4000),
  });
  return { verified: true, users: listed.users, libraryMethod: listed.libraryMethod, note: null };
}
