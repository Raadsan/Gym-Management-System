import { prisma } from "../../../lib/prisma.js";
import { ATTENDANCE_TIMEZONE, calendarDate, dayBounds } from "./attendance.helpers.js";

const logInclude = {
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
      branchId: true,
      status: true,
      connectionStatus: true,
      branch: { select: { id: true, branchName: true, branchCode: true } },
    },
  },
  memberBiometric: { select: { id: true, deviceUserId: true, status: true } },
};

function httpError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function assertBranch(access, branchId) {
  if (access?.branchIds && !access.branchIds.includes(branchId)) {
    throw httpError("You cannot view attendance for this branch", 403);
  }
}

function deviceBranchWhere(access, branchId) {
  if (branchId) {
    assertBranch(access, branchId);
    return { device: { branchId } };
  }
  if (access?.branchIds) return { device: { branchId: { in: access.branchIds } } };
  return {};
}

export async function listScans(query, access) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 10;
  const where = {
    ...deviceBranchWhere(access, query.branchId),
    ...(query.deviceId ? { deviceId: query.deviceId } : {}),
    ...(query.decision ? { decision: query.decision } : {}),
    ...(query.denialReason ? { denialReason: query.denialReason } : {}),
  };
  if (query.dateFrom || query.dateTo) {
    where.scannedAt = {};
    if (query.dateFrom) where.scannedAt.gte = dayBounds(query.dateFrom).start;
    if (query.dateTo) where.scannedAt.lt = dayBounds(query.dateTo).end;
  }
  if (query.search) {
    where.OR = [
      { deviceUserId: { contains: query.search } },
      { member: { fullName: { contains: query.search } } },
      { member: { memberCode: { contains: query.search } } },
      { member: { phone: { contains: query.search } } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.deviceAttendanceLog.count({ where }),
    prisma.deviceAttendanceLog.findMany({
      where,
      include: logInclude,
      orderBy: { scannedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    items,
    meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  };
}

export async function getScan(id, access) {
  const row = await prisma.deviceAttendanceLog.findUnique({ where: { id }, include: logInclude });
  if (!row) throw httpError("Attendance scan not found", 404);
  assertBranch(access, row.device.branchId);
  const membership = row.memberId
    ? await prisma.membership.findFirst({
        where: { memberId: row.memberId },
        include: { payments: true, plan: { select: { name: true } } },
        orderBy: { expiryDate: "desc" },
      })
    : null;
  return { ...row, membership };
}

export async function listDaily(query, access) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 10;
  const date = query.date || calendarDate(new Date());
  const where = {
    attendanceDate: new Date(`${date}T00:00:00.000Z`),
    ...(access?.branchIds ? { member: { branchId: { in: access.branchIds } } } : {}),
  };
  if (query.branchId) {
    assertBranch(access, query.branchId);
    where.member = { branchId: query.branchId };
  }
  if (query.search) {
    where.member = {
      ...(where.member ?? {}),
      OR: [
        { fullName: { contains: query.search } },
        { memberCode: { contains: query.search } },
        { phone: { contains: query.search } },
      ],
    };
  }
  const [total, items] = await Promise.all([
    prisma.memberAttendance.count({ where }),
    prisma.memberAttendance.findMany({
      where,
      include: {
        member: {
          select: {
            memberCode: true,
            fullName: true,
            phone: true,
            branch: { select: { id: true, branchName: true } },
          },
        },
        membership: { select: { id: true, status: true, membershipNumber: true, plan: { select: { name: true } } } },
        device: { select: { id: true, name: true, serialNumber: true } },
      },
      orderBy: { firstScanAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    items,
    meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)), date, timeZone: ATTENDANCE_TIMEZONE },
  };
}

export async function statistics(query, access) {
  const today = calendarDate(new Date());
  const { start, end } = dayBounds(today);
  const where = {
    scannedAt: { gte: start, lt: end },
    ...deviceBranchWhere(access, query.branchId),
  };
  const dailyWhere = {
    attendanceDate: new Date(`${today}T00:00:00.000Z`),
    ...(query.branchId
      ? { member: { branchId: query.branchId } }
      : access?.branchIds
        ? { member: { branchId: { in: access.branchIds } } }
        : {}),
  };
  const [total, allowed, denied, paymentIncomplete, expired, daily] = await Promise.all([
    prisma.deviceAttendanceLog.count({ where }),
    prisma.deviceAttendanceLog.count({ where: { ...where, decision: "ALLOWED" } }),
    prisma.deviceAttendanceLog.count({ where: { ...where, decision: "DENIED" } }),
    prisma.deviceAttendanceLog.count({ where: { ...where, denialReason: "PAYMENT_INCOMPLETE" } }),
    prisma.deviceAttendanceLog.count({ where: { ...where, denialReason: "MEMBERSHIP_EXPIRED" } }),
    prisma.memberAttendance.findMany({
      where: dailyWhere,
      select: { memberId: true },
    }),
  ]);
  return {
    date: today,
    timeZone: ATTENDANCE_TIMEZONE,
    totalScans: total,
    allowedScans: allowed,
    deniedScans: denied,
    membersAttended: new Set(daily.map((row) => row.memberId)).size,
    dailyAttendance: daily.length,
    paymentIncomplete,
    expiredMembership: expired,
  };
}

export async function syncStatus(access) {
  const devices = await prisma.biometricDevice.findMany({
    where: access?.branchIds ? { branchId: { in: access.branchIds } } : {},
    select: {
      id: true,
      name: true,
      serialNumber: true,
      status: true,
      connectionMode: true,
      connectionStatus: true,
      branch: { select: { id: true, branchName: true } },
      lastSyncAt: true,
      lastSyncStatus: true,
      lastSyncError: true,
      lastSyncRetrieved: true,
      lastSyncProcessed: true,
      lastSyncDuplicates: true,
      lastSyncAllowed: true,
      lastSyncDenied: true,
      lastSuccessfulSyncAt: true,
      lastSeenAt: true,
    },
    orderBy: { name: "asc" },
  });
  return devices;
}
