import { prisma } from "../../../lib/prisma.js";
import { deviceConnection } from "../device.connection.js";

const deviceInclude = {
  branch: {
    select: {
      id: true,
      branchCode: true,
      branchName: true,
      status: true,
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
    throw httpError("You cannot manage devices for this branch", 403);
  }
}

async function assertActiveBranch(branchId) {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, status: true },
  });
  if (!branch) throw httpError("Branch not found", 404);
  if (branch.status !== "ACTIVE") {
    throw httpError("Devices can only be assigned to an active branch", 400);
  }
  return branch;
}

async function getDeviceOrThrow(id, access) {
  const device = await prisma.biometricDevice.findUnique({
    where: { id },
    include: deviceInclude,
  });
  if (!device) throw httpError("Device not found", 404);
  assertBranchAccess(access, device.branchId);
  return device;
}

function toTcpConfig(device) {
  return {
    ip: device.ipAddress,
    port: device.port,
    timeout: Number(process.env.ZK_DEVICE_TIMEOUT || 10000),
    inport: Number(process.env.ZK_DEVICE_INPORT || 4000),
  };
}

function persistableStatus(connectionStatus) {
  if (connectionStatus === "ONLINE") return "ONLINE";
  if (connectionStatus === "UNKNOWN") return "UNKNOWN";
  return "OFFLINE";
}

export async function listDevices(query, access) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 10;
  const where = {};

  if (access?.branchIds) where.branchId = { in: access.branchIds };
  if (query.branchId) {
    assertBranchAccess(access, query.branchId);
    where.branchId = query.branchId;
  }
  if (query.status) where.status = query.status;
  if (query.connectionStatus) where.connectionStatus = query.connectionStatus;
  if (query.search?.trim()) {
    const q = query.search.trim();
    where.OR = [
      { name: { contains: q } },
      { serialNumber: { contains: q } },
      { deviceModel: { contains: q } },
    ];
  }

  const sort = query.sort || "createdAt";
  const direction = query.direction || "desc";

  const [total, rows] = await Promise.all([
    prisma.biometricDevice.count({ where }),
    prisma.biometricDevice.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { [sort]: direction },
      include: deviceInclude,
    }),
  ]);

  return {
    items: rows,
    meta: {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function deviceStats(access) {
  const where = access?.branchIds ? { branchId: { in: access.branchIds } } : {};
  const [total, online, offline, inactive] = await Promise.all([
    prisma.biometricDevice.count({ where }),
    prisma.biometricDevice.count({ where: { ...where, connectionStatus: "ONLINE" } }),
    prisma.biometricDevice.count({ where: { ...where, connectionStatus: "OFFLINE" } }),
    prisma.biometricDevice.count({ where: { ...where, status: "INACTIVE" } }),
  ]);
  return { total, online, offline, inactive };
}

export async function getDevice(id, access) {
  return getDeviceOrThrow(id, access);
}

export async function createDevice(body, access) {
  assertBranchAccess(access, body.branchId);
  await assertActiveBranch(body.branchId);

  const duplicate = await prisma.biometricDevice.findUnique({
    where: { serialNumber: body.serialNumber },
    select: { id: true },
  });
  if (duplicate) throw httpError("A device with this serial number already exists", 409);

  return prisma.biometricDevice.create({
    data: {
      name: body.name,
      serialNumber: body.serialNumber,
      deviceModel: body.deviceModel,
      branchId: body.branchId,
      connectionMode: body.connectionMode,
      ipAddress: body.connectionMode === "TCP" ? body.ipAddress : body.ipAddress || null,
      port: body.port ?? 4370,
      status: "ACTIVE",
      connectionStatus: "UNKNOWN",
    },
    include: deviceInclude,
  });
}

export async function updateDevice(id, body, access) {
  const current = await getDeviceOrThrow(id, access);
  if (body.branchId) {
    assertBranchAccess(access, body.branchId);
    await assertActiveBranch(body.branchId);
  }
  if (body.serialNumber && body.serialNumber !== current.serialNumber) {
    const duplicate = await prisma.biometricDevice.findUnique({
      where: { serialNumber: body.serialNumber },
      select: { id: true },
    });
    if (duplicate) throw httpError("A device with this serial number already exists", 409);
  }

  const nextMode = body.connectionMode ?? current.connectionMode;
  const nextIp = body.ipAddress !== undefined ? body.ipAddress : current.ipAddress;
  const nextPort = body.port ?? current.port;
  if (nextMode === "TCP") {
    if (!nextIp) throw httpError("A valid IPv4 address is required for TCP devices", 400);
    if (!nextPort) throw httpError("Port is required for TCP devices", 400);
  }

  const connectionChanged =
    nextMode !== current.connectionMode ||
    nextIp !== current.ipAddress ||
    Number(nextPort) !== Number(current.port);

  const updated = await prisma.biometricDevice.update({
    where: { id },
    data: {
      ...(body.name != null ? { name: body.name } : {}),
      ...(body.serialNumber != null ? { serialNumber: body.serialNumber } : {}),
      ...(body.deviceModel != null ? { deviceModel: body.deviceModel } : {}),
      ...(body.branchId != null ? { branchId: body.branchId } : {}),
      ...(body.connectionMode != null ? { connectionMode: body.connectionMode } : {}),
      ...(body.ipAddress !== undefined ? { ipAddress: body.ipAddress || null } : {}),
      ...(body.port != null ? { port: body.port } : {}),
      ...(body.status != null ? { status: body.status } : {}),
      ...(connectionChanged ? { connectionStatus: "UNKNOWN" } : {}),
    },
    include: deviceInclude,
  });

  if (connectionChanged && current.ipAddress && current.port) {
    await deviceConnection.releaseIfMatches(current.ipAddress, current.port);
  }

  return updated;
}

export async function changeDeviceStatus(id, status, access) {
  const current = await getDeviceOrThrow(id, access);
  const updated = await prisma.biometricDevice.update({
    where: { id },
    data: {
      status,
      ...(status === "INACTIVE" ? { connectionStatus: "OFFLINE" } : {}),
    },
    include: deviceInclude,
  });
  if (status === "INACTIVE" && current.ipAddress && current.port) {
    await deviceConnection.releaseIfMatches(current.ipAddress, current.port);
  }
  return updated;
}

export async function deleteDevice(id, access) {
  await getDeviceOrThrow(id, access);
  const [biometrics, logs, attendances] = await Promise.all([
    prisma.memberBiometric.count({ where: { deviceId: id } }),
    prisma.deviceAttendanceLog.count({ where: { deviceId: id } }),
    prisma.memberAttendance.count({ where: { deviceId: id } }),
  ]);
  if (biometrics || logs || attendances) {
    throw httpError(
      "This device has biometric registrations or attendance history. Deactivate it instead of deleting it.",
      400
    );
  }
  const current = await prisma.biometricDevice.delete({ where: { id } });
  if (current.ipAddress && current.port) {
    await deviceConnection.releaseIfMatches(current.ipAddress, current.port);
  }
  return { message: "Device deleted" };
}

async function requireTcpDevice(id, access) {
  const device = await getDeviceOrThrow(id, access);
  if (device.status !== "ACTIVE") {
    throw httpError("Inactive devices cannot be contacted", 400);
  }
  if (device.connectionMode !== "TCP") {
    throw httpError(
      "ADMS devices are not contacted through the TCP node-zklib connection. Configure ADMS separately.",
      400
    );
  }
  if (!device.ipAddress || !device.port) {
    throw httpError("This device has no TCP address", 400);
  }
  return device;
}

async function saveProbe(deviceId, probe) {
  const data = {
    connectionStatus: persistableStatus(probe.connectionStatus),
  };
  if (probe.isOnline && probe.lastSeenAt) data.lastSeenAt = new Date(probe.lastSeenAt);
  await prisma.biometricDevice.update({ where: { id: deviceId }, data });
}

export async function testDeviceConnection(id, access) {
  const device = await requireTcpDevice(id, access);
  try {
    const result = await deviceConnection.testStoredDevice(toTcpConfig(device));
    await saveProbe(device.id, result);
    return {
      success: true,
      connectionStatus: "ONLINE",
      connectionType: result.connectionType,
      userCounts: result.info?.userCounts ?? null,
      logCounts: result.info?.logCounts ?? null,
      logCapacity: result.info?.logCapacity ?? null,
      lastSeenAt: result.lastSeenAt,
      error: null,
    };
  } catch (error) {
    await prisma.biometricDevice.update({
      where: { id: device.id },
      data: { connectionStatus: "OFFLINE" },
    });
    return {
      success: false,
      connectionStatus: "OFFLINE",
      connectionType: null,
      userCounts: null,
      logCounts: null,
      logCapacity: null,
      lastSeenAt: device.lastSeenAt,
      error: error instanceof Error ? error.message : "Connection failed",
    };
  }
}

export async function getDeviceLiveStatus(id, access) {
  const device = await requireTcpDevice(id, access);
  const probe = await deviceConnection.probeStoredDevice(toTcpConfig(device));
  await saveProbe(device.id, probe);
  return {
    connectionStatus: persistableStatus(probe.connectionStatus),
    isOnline: probe.isOnline,
    lastSeenAt: probe.lastSeenAt,
    lastError: probe.lastError,
    checkedAt: probe.checkedAt,
    info: probe.info,
  };
}

export async function getDeviceLiveInfo(id, access) {
  const device = await requireTcpDevice(id, access);
  const result = await deviceConnection.testStoredDevice(toTcpConfig(device));
  await saveProbe(device.id, result);
  return {
    userCounts: result.info?.userCounts ?? null,
    logCounts: result.info?.logCounts ?? null,
    logCapacity: result.info?.logCapacity ?? null,
    connectionType: result.connectionType,
    ipAddress: device.ipAddress,
    serialNumber: device.serialNumber,
  };
}
