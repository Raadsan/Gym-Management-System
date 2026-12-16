import { prisma } from "../../lib/prisma.js";
import { syncMembershipStatuses } from "../membership/membershipService.js";

const WEEK_DAY_BY_JS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

function parseDateInput(value, fallback) {
  if (!value) return fallback;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim());
  if (match) {
    return new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3])
    );
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

function pctChange(current, previous) {
  if (previous === 0) return current === 0 ? 0 : 100;
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

function money(n) {
  return Number(Number(n || 0).toFixed(2));
}

function previousPeriod(from, to) {
  const ms = to.getTime() - from.getTime();
  const prevTo = new Date(from.getTime() - 1);
  const prevFrom = new Date(prevTo.getTime() - ms);
  return { from: startOfDay(prevFrom), to: endOfDay(prevTo) };
}

async function sumPaymentsBetween(from, to) {
  const agg = await prisma.membershipPayment.aggregate({
    where: {
      paymentDate: { gte: from, lte: to },
    },
    _sum: { amount: true },
  });
  return money(agg._sum.amount);
}

async function sumAllPayments() {
  const agg = await prisma.membershipPayment.aggregate({
    _sum: { amount: true },
  });
  return money(agg._sum.amount);
}

async function countMembershipsCreatedBetween(from, to) {
  return prisma.membership.count({
    where: { createdAt: { gte: from, lte: to } },
  });
}

async function countExpiredBetween(from, to) {
  return prisma.membership.count({
    where: {
      status: "EXPIRED",
      expiryDate: { gte: from, lte: to },
    },
  });
}

async function membershipTrend(months = 6) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  start.setHours(0, 0, 0, 0);

  const rows = await prisma.membership.findMany({
    where: { createdAt: { gte: start } },
    select: { createdAt: true },
  });

  const buckets = [];
  for (let i = 0; i < months; i += 1) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    buckets.push({
      key: `${d.getFullYear()}-${d.getMonth()}`,
      month: MONTH_LABELS[d.getMonth()],
      members: 0,
    });
  }

  const index = new Map(buckets.map((b, i) => [b.key, i]));
  for (const row of rows) {
    const d = new Date(row.createdAt);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    const i = index.get(key);
    if (i != null) buckets[i].members += 1;
  }

  return buckets.map(({ month, members }) => ({ month, members }));
}

async function membersByPlan() {
  const rows = await prisma.membership.groupBy({
    by: ["planId"],
    where: { status: "ACTIVE" },
    _count: { _all: true },
  });

  if (!rows.length) return [];

  const plans = await prisma.membershipPlan.findMany({
    where: { id: { in: rows.map((r) => r.planId) } },
    select: { id: true, name: true },
  });
  const names = new Map(plans.map((p) => [p.id, p.name]));

  return rows
    .map((r) => ({
      planId: r.planId,
      name: names.get(r.planId) ?? "Other",
      count: r._count._all,
    }))
    .sort((a, b) => b.count - a.count);
}

async function recentMemberships(limit = 5) {
  const rows = await prisma.membership.findMany({
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      member: { select: { fullName: true, memberCode: true } },
      plan: { select: { name: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.member?.fullName ?? "Member",
    memberCode: row.member?.memberCode ?? null,
    plan: row.plan?.name ?? "Plan",
    startDate: row.startDate,
    expiryDate: row.expiryDate,
    status: row.status,
  }));
}

async function todayShifts() {
  const weekDay = WEEK_DAY_BY_JS[new Date().getDay()];
  const shifts = await prisma.shift.findMany({
    where: {
      status: "ACTIVE",
      workingDays: { some: { day: weekDay } },
    },
    include: {
      workingDays: true,
      trainerShifts: {
        include: {
          trainer: {
            select: { fullName: true, status: true },
          },
        },
      },
    },
    orderBy: [{ startTime: "asc" }, { name: "asc" }],
  });

  return shifts.map((shift) => {
    const trainers = (shift.trainerShifts ?? [])
      .map((link) => link.trainer)
      .filter((t) => t && t.status === "ACTIVE")
      .map((t) => t.fullName);
    const { trainerShifts, workingDays, ...rest } = shift;
    return {
      id: rest.id,
      name: rest.name,
      gender: rest.gender,
      startTime: rest.startTime,
      endTime: rest.endTime,
      trainers,
      trainerLabel: trainers.length ? trainers.join(", ") : "No trainer assigned",
    };
  });
}

export async function getDashboardOverview({ from: fromRaw, to: toRaw } = {}) {
  await syncMembershipStatuses();

  const today = new Date();
  const defaultFrom = startOfDay(new Date(today.getFullYear(), today.getMonth(), 1));
  const defaultTo = endOfDay(today);

  const from = startOfDay(parseDateInput(fromRaw, defaultFrom));
  const to = endOfDay(parseDateInput(toRaw, defaultTo));
  const prev = previousPeriod(from, to);

  const [
    activeMembers,
    expiredMembers,
    totalRevenue,
    periodRevenue,
    prevRevenue,
    periodSignups,
    prevSignups,
    periodExpired,
    prevExpired,
    totalEmployees,
    activeEmployees,
    trend,
    byPlan,
    recent,
    shiftsToday,
  ] = await Promise.all([
    prisma.membership.count({ where: { status: "ACTIVE" } }),
    prisma.membership.count({ where: { status: "EXPIRED" } }),
    sumAllPayments(),
    sumPaymentsBetween(from, to),
    sumPaymentsBetween(prev.from, prev.to),
    countMembershipsCreatedBetween(from, to),
    countMembershipsCreatedBetween(prev.from, prev.to),
    countExpiredBetween(from, to),
    countExpiredBetween(prev.from, prev.to),
    prisma.employee.count(),
    prisma.employee.count({ where: { status: "ACTIVE" } }),
    membershipTrend(6),
    membersByPlan(),
    recentMemberships(5),
    todayShifts(),
  ]);

  return {
    range: {
      from: from.toISOString(),
      to: to.toISOString(),
    },
    kpis: {
      activeMembers: {
        value: activeMembers,
        growthPct: pctChange(periodSignups, prevSignups),
      },
      // All-time payments; growth still compares selected range vs previous range.
      monthlyRevenue: {
        value: totalRevenue,
        growthPct: pctChange(periodRevenue, prevRevenue),
      },
      expiredMembers: {
        value: expiredMembers,
        growthPct: pctChange(periodExpired, prevExpired),
      },
      totalEmployees: {
        value: totalEmployees,
        growthPct: 0,
        active: activeEmployees,
      },
    },
    membershipTrend: trend,
    membersByPlan: byPlan,
    recentMemberships: recent,
    todayShifts: shiftsToday,
  };
}
