import { prisma } from "../../../lib/prisma.js";
import {
  ATTENDANCE_TIMEZONE,
  addCalendarDays,
  calendarDate,
  dayBounds,
  eachDate,
  weekRange,
} from "./attendance.helpers.js";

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

async function resolveFilters(access, filters) {
  if (filters.branchId) assertBranch(access, filters.branchId);
  if (filters.deviceId) {
    const device = await prisma.biometricDevice.findUnique({
      where: { id: filters.deviceId },
      select: { id: true, branchId: true },
    });
    if (!device) throw httpError("Device not found", 404);
    assertBranch(access, device.branchId);
    if (filters.branchId && device.branchId !== filters.branchId) {
      throw httpError("This device does not belong to the selected branch", 400);
    }
  }
  if (filters.memberId) {
    const member = await prisma.member.findUnique({
      where: { id: filters.memberId },
      select: { id: true, branchId: true },
    });
    if (!member) throw httpError("Member not found", 404);
    assertBranch(access, member.branchId);
    if (filters.branchId && member.branchId !== filters.branchId) {
      throw httpError("This member does not belong to the selected branch", 400);
    }
  }
}

function scanWhere(access, filters, dateFrom, dateTo) {
  const { start } = dayBounds(dateFrom);
  const { end } = dayBounds(dateTo);
  const where = { scannedAt: { gte: start, lt: end } };
  if (filters.deviceId) where.deviceId = filters.deviceId;
  if (filters.memberId) where.memberId = filters.memberId;
  if (filters.decision) where.decision = filters.decision;
  if (filters.denialReason) where.denialReason = filters.denialReason;
  if (filters.branchId) where.device = { branchId: filters.branchId };
  else if (access?.branchIds) where.device = { branchId: { in: access.branchIds } };
  return where;
}

function attendanceWhere(access, filters, dateFrom, dateTo) {
  const where = {
    attendanceDate: {
      gte: new Date(`${dateFrom}T00:00:00.000Z`),
      lte: new Date(`${dateTo}T00:00:00.000Z`),
    },
  };
  if (filters.deviceId) where.deviceId = filters.deviceId;
  if (filters.memberId) where.memberId = filters.memberId;
  if (filters.branchId) where.member = { branchId: filters.branchId };
  else if (access?.branchIds) where.member = { branchId: { in: access.branchIds } };
  return where;
}

const attendanceInclude = {
  member: {
    select: {
      id: true,
      memberCode: true,
      fullName: true,
      branch: { select: { id: true, branchName: true } },
    },
  },
  device: { select: { id: true, name: true, branch: { select: { branchName: true } } } },
  membership: { select: { id: true, status: true, plan: { select: { name: true } } } },
};

function countScans(scans) {
  let allowed = 0;
  let denied = 0;
  for (const scan of scans) {
    if (scan.decision === "ALLOWED") allowed += 1;
    else denied += 1;
  }
  return { totalScans: scans.length, allowedScans: allowed, deniedScans: denied };
}

function showAttendanceRows(filters) {
  return filters.decision !== "DENIED" && !filters.denialReason;
}

export async function dailyReport(filters, access) {
  const date = filters.date || calendarDate(new Date());
  await resolveFilters(access, filters);
  const scans = await prisma.deviceAttendanceLog.findMany({
    where: scanWhere(access, filters, date, date),
    select: { decision: true, memberId: true },
  });
  const rows = showAttendanceRows(filters)
    ? await prisma.memberAttendance.findMany({
        where: attendanceWhere(access, filters, date, date),
        include: attendanceInclude,
        orderBy: { firstScanAt: "asc" },
      })
    : [];
  return {
    date,
    timeZone: ATTENDANCE_TIMEZONE,
    uniqueMembers: rows.length,
    ...countScans(scans),
    rows: rows.map(presentRow),
  };
}

export async function weeklyReport(filters, access) {
  const anchor = filters.date || filters.dateFrom || calendarDate(new Date());
  const range = filters.dateFrom && filters.dateTo
    ? { dateFrom: filters.dateFrom, dateTo: filters.dateTo }
    : weekRange(anchor);
  const report = await rangeReport(range, access, filters);
  const { attendance, ...publicReport } = report;
  return publicReport;
}

export async function monthlyReport(filters, access) {
  const now = calendarDate(new Date());
  const year = Number(filters.year || now.slice(0, 4));
  const month = Number(filters.month || now.slice(5, 7));
  const dateFrom = `${year}-${String(month).padStart(2, "0")}-01`;
  const dateTo = addCalendarDays(addCalendarDays(dateFrom, 32).slice(0, 7) + "-01", -1);
  const report = await rangeReport({ dateFrom, dateTo }, access, filters);
  const detailedScans = await prisma.deviceAttendanceLog.findMany({
    where: scanWhere(access, filters, dateFrom, dateTo),
    select: {
      decision: true,
      device: { select: { name: true, branch: { select: { branchName: true } } } },
    },
  });
  const byBranch = mergeGroups(
    groupAttendance(report.attendance, (row) => row.member.branch?.branchName || "Unknown"),
    groupScans(detailedScans, (scan) => scan.device.branch?.branchName || "Unknown")
  );
  const byDevice = mergeGroups(
    groupAttendance(report.attendance, (row) => row.device.name),
    groupScans(detailedScans, (scan) => scan.device.name)
  );
  const frequent = [...report.attendance.reduce((map, row) => {
    const current = map.get(row.memberId) || {
      memberId: row.memberId,
      memberCode: row.member.memberCode,
      fullName: row.member.fullName,
      daysAttended: 0,
    };
    current.daysAttended += 1;
    map.set(row.memberId, current);
    return map;
  }, new Map()).values()].sort((a, b) => b.daysAttended - a.daysAttended).slice(0, 10);
  return {
    year,
    month,
    timeZone: ATTENDANCE_TIMEZONE,
    dateFrom,
    dateTo,
    uniqueAttendance: report.attendance.length,
    uniqueMembers: report.uniqueMembers,
    allowedScans: report.allowedScans,
    deniedScans: report.deniedScans,
    totalScans: report.totalScans,
    days: report.days,
    rows: report.rows,
    byBranch,
    byDevice,
    frequentMembers: frequent,
  };
}

async function rangeReport(range, access, filters) {
  await resolveFilters(access, filters);
  const scans = await prisma.deviceAttendanceLog.findMany({
    where: scanWhere(access, filters, range.dateFrom, range.dateTo),
    select: { decision: true, scannedAt: true, memberId: true },
  });
  const attendance = showAttendanceRows(filters)
    ? await prisma.memberAttendance.findMany({
        where: attendanceWhere(access, filters, range.dateFrom, range.dateTo),
        include: attendanceInclude,
        orderBy: [{ attendanceDate: "asc" }, { firstScanAt: "asc" }],
      })
    : [];
  const days = eachDate(range.dateFrom, range.dateTo).map((date) => {
    const dayScans = scans.filter((scan) => calendarDate(scan.scannedAt) === date);
    const members = new Set(
      attendance
        .filter((row) => calendarDate(row.attendanceDate) === date)
        .map((row) => row.memberId)
    );
    return { date, uniqueMembers: members.size, ...countScans(dayScans) };
  });
  return {
    ...range,
    timeZone: ATTENDANCE_TIMEZONE,
    uniqueMembers: new Set(attendance.map((row) => row.memberId)).size,
    ...countScans(scans),
    days,
    rows: attendance.map(presentRow),
    attendance,
  };
}

function groupAttendance(rows, labelOf) {
  const groups = new Map();
  for (const row of rows) {
    const label = labelOf(row);
    const current = groups.get(label) || { label, members: new Set() };
    current.members.add(row.memberId);
    groups.set(label, current);
  }
  return [...groups.values()].map((group) => ({
    label: group.label,
    uniqueMembers: group.members.size,
    allowedScans: 0,
    deniedScans: 0,
  }));
}

function groupScans(scans, labelOf) {
  const groups = new Map();
  for (const scan of scans) {
    const label = labelOf(scan);
    const current = groups.get(label) || { label, uniqueMembers: 0, allowedScans: 0, deniedScans: 0 };
    if (scan.decision === "ALLOWED") current.allowedScans += 1;
    else current.deniedScans += 1;
    groups.set(label, current);
  }
  return [...groups.values()];
}

function mergeGroups(attendanceGroups, scanGroups) {
  const merged = new Map();
  for (const group of [...attendanceGroups, ...scanGroups]) {
    const current = merged.get(group.label) || {
      label: group.label,
      uniqueMembers: 0,
      allowedScans: 0,
      deniedScans: 0,
    };
    current.uniqueMembers = Math.max(current.uniqueMembers, group.uniqueMembers);
    current.allowedScans += group.allowedScans;
    current.deniedScans += group.deniedScans;
    merged.set(group.label, current);
  }
  return [...merged.values()];
}

function presentRow(row) {
  return {
    memberId: row.memberId,
    memberCode: row.member.memberCode,
    fullName: row.member.fullName,
    branch: row.member.branch?.branchName ?? row.device.branch?.branchName ?? "—",
    device: row.device.name,
    firstScanAt: row.firstScanAt,
    attendanceDate: calendarDate(row.attendanceDate),
    membership: row.membership?.plan?.name ?? null,
    membershipStatus: row.membership?.status ?? null,
  };
}

export async function exportReport(filters, access) {
  const kind = filters.report || "daily";
  let headers;
  let lines;
  let filename;
  if (kind === "monthly") {
    const report = await monthlyReport(filters, access);
    headers = ["Date", "Unique members", "Allowed scans", "Denied scans", "Total scans"];
    lines = report.days.map((day) => [day.date, day.uniqueMembers, day.allowedScans, day.deniedScans, day.totalScans]);
    filename = `attendance-monthly-${report.year}-${String(report.month).padStart(2, "0")}.csv`;
  } else if (kind === "weekly") {
    const report = await weeklyReport(filters, access);
    headers = ["Date", "Unique members", "Allowed scans", "Denied scans", "Total scans"];
    lines = report.days.map((day) => [day.date, day.uniqueMembers, day.allowedScans, day.deniedScans, day.totalScans]);
    filename = `attendance-weekly-${report.dateFrom}.csv`;
  } else {
    const report = await dailyReport(filters, access);
    headers = ["Member code", "Member name", "Branch", "Device", "First scan", "Membership", "Status"];
    lines = report.rows.map((row) => [
      row.memberCode,
      row.fullName,
      row.branch,
      row.device,
      row.firstScanAt,
      row.membership ?? "",
      row.membershipStatus ?? "",
    ]);
    filename = `attendance-daily-${report.date}.csv`;
  }
  const body = [headers, ...lines].map((line) => line.map(csvCell).join(",")).join("\r\n");
  return { filename, body };
}

function csvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}
