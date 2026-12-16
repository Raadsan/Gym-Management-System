import {
  paymentStatus,
  sumPayments,
  toMembershipCalendarDate,
} from "../../utils/membershipCalcs.js";

/**
 * True when start calendar day is after expiry calendar day (anomalous).
 */
export function isInvertedMembershipDateRange(row) {
  if (!row?.startDate || !row?.expiryDate) return false;
  const start = toMembershipCalendarDate(row.startDate);
  const expiry = toMembershipCalendarDate(row.expiryDate);
  return start.getTime() > expiry.getTime();
}

/**
 * Valid "current" membership: ACTIVE, non-inverted dates, and today in [start, expiry].
 */
export function isCurrentlyValidMembership(row, now = new Date()) {
  if (!row) return false;
  if (row.status !== "ACTIVE") return false;
  if (isInvertedMembershipDateRange(row)) return false;
  if (!row.startDate || !row.expiryDate) return false;

  const today = toMembershipCalendarDate(now);
  const start = toMembershipCalendarDate(row.startDate);
  const expiry = toMembershipCalendarDate(row.expiryDate);
  if (today.getTime() < start.getTime()) return false;
  if (today.getTime() > expiry.getTime()) return false;
  return true;
}

/**
 * Parse sequential membership numbers (MS-00004 → 4). Unnumbered rows rank lowest.
 */
export function membershipNumberRank(membershipNumber) {
  if (membershipNumber == null || membershipNumber === "") return -1;
  const match = String(membershipNumber).trim().match(/^MS-(\d+)$/i);
  return match ? Number(match[1]) : -1;
}

/**
 * Deterministic recency for membership ordering.
 * Prefer higher MS-##### (renewal sequence), then activatedAt, createdAt, startDate, id.
 * Returns > 0 if `a` is more recent than `b`.
 * Never uses createdAt alone when membership numbers differ.
 */
export function compareMembershipRecency(a, b) {
  const aNum = membershipNumberRank(a?.membershipNumber);
  const bNum = membershipNumberRank(b?.membershipNumber);
  if (aNum !== bNum) return aNum - bNum;

  const aAct =
    a?.activatedAt != null && a.activatedAt !== ""
      ? new Date(a.activatedAt).getTime()
      : null;
  const bAct =
    b?.activatedAt != null && b.activatedAt !== ""
      ? new Date(b.activatedAt).getTime()
      : null;
  if (aAct != null && bAct != null && aAct !== bAct) return aAct - bAct;

  const createdDiff =
    new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  if (createdDiff !== 0) return createdDiff;

  const startDiff =
    new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
  if (startDiff !== 0) return startDiff;

  if (a.id === b.id) return 0;
  return a.id > b.id ? 1 : -1;
}

/**
 * Selection rank for "current membership" per member.
 * Returns > 0 if `a` should win over `b`.
 *
 * Priority:
 * 1. Currently valid ACTIVE (date range includes today, non-inverted)
 * 2. Non-inverted over inverted
 * 3. ACTIVE status over non-ACTIVE (e.g. future ACTIVE before EXPIRED)
 * 4. Deterministic recency
 */
export function compareMembershipSelection(a, b, now = new Date()) {
  const aValid = isCurrentlyValidMembership(a, now);
  const bValid = isCurrentlyValidMembership(b, now);
  if (aValid !== bValid) return aValid ? 1 : -1;

  const aInverted = isInvertedMembershipDateRange(a);
  const bInverted = isInvertedMembershipDateRange(b);
  if (aInverted !== bInverted) return aInverted ? -1 : 1;

  const aActive = a?.status === "ACTIVE";
  const bActive = b?.status === "ACTIVE";
  if (aActive !== bActive) return aActive ? 1 : -1;

  return compareMembershipRecency(a, b);
}

/**
 * Group by memberId and keep only the preferred current membership for each.
 * Does not mutate or delete historical rows.
 *
 * @template {{ id: string, memberId: string, status?: string, createdAt: Date|string, startDate: Date|string, expiryDate?: Date|string, activatedAt?: Date|string|null }} T
 * @param {T[]} memberships
 * @param {{ now?: Date }} [options]
 * @returns {T[]}
 */
export function selectLatestMembershipPerMember(memberships, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const latestByMember = new Map();
  for (const row of memberships ?? []) {
    if (!row?.memberId) continue;
    const current = latestByMember.get(row.memberId);
    if (!current || compareMembershipSelection(row, current, now) > 0) {
      latestByMember.set(row.memberId, row);
    }
  }
  return [...latestByMember.values()];
}

/**
 * Board/detail display: one row per member = last issued MS-##### (e.g. MS-00014
 * over older ACTIVE MS-00013). Lifecycle/auth keep using selectLatestMembershipPerMember.
 *
 * @template {{ id: string, memberId: string, membershipNumber?: string|null, createdAt: Date|string, startDate: Date|string, activatedAt?: Date|string|null }} T
 * @param {T[]} memberships
 * @returns {T[]}
 */
export function selectLastIssuedMembershipPerMember(memberships) {
  const latestByMember = new Map();
  for (const row of memberships ?? []) {
    if (!row?.memberId) continue;
    const current = latestByMember.get(row.memberId);
    if (!current || compareMembershipRecency(row, current) > 0) {
      latestByMember.set(row.memberId, row);
    }
  }
  return [...latestByMember.values()];
}

export function isMembershipFullyPaid(membership) {
  if (!membership) return false;
  const paid = sumPayments(membership.payments ?? []);
  return paymentStatus(membership.totalAmount, paid) === "PAID";
}

/**
 * Shared selector for board / lifecycle restore / attendance alignment.
 * Prefers the same current membership as selectLatestMembershipPerMember.
 * When requireFullyPaid=true (restore path), unpaid current membership is denied.
 *
 * An older EXPIRED row never overrides a newer valid ACTIVE renewal.
 */
export function selectCurrentMembership(memberships, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const requireFullyPaid = options.requireFullyPaid === true;
  const list = Array.isArray(memberships) ? memberships : [];
  if (!list.length) {
    return {
      membership: null,
      denialReason: "MEMBERSHIP_NOT_FOUND",
      fullyPaid: false,
      validNow: false,
    };
  }

  const [current] = selectLatestMembershipPerMember(list, { now });
  const validNow = isCurrentlyValidMembership(current, now);
  const fullyPaid = isMembershipFullyPaid(current);

  if (!validNow) {
    return {
      membership: current,
      denialReason:
        current?.status === "EXPIRED" ||
        (current?.expiryDate &&
          toMembershipCalendarDate(now).getTime() >
            toMembershipCalendarDate(current.expiryDate).getTime())
          ? "MEMBERSHIP_EXPIRED"
          : "MEMBERSHIP_INVALID",
      fullyPaid,
      validNow: false,
    };
  }
  if (requireFullyPaid && !fullyPaid) {
    return {
      membership: current,
      denialReason: "PAYMENT_INCOMPLETE",
      fullyPaid: false,
      validNow: true,
    };
  }
  return {
    membership: current,
    denialReason: null,
    fullyPaid,
    validNow: true,
  };
}

/**
 * Apply board filters to an already-reduced latest-membership set.
 * Status/plan/shift/training filters run AFTER latest selection so a renewed
 * ACTIVE member is not also listed under an old EXPIRED row.
 */
export function filterLatestMemberships(latestRows, filters = {}) {
  const {
    status,
    planId,
    shiftId,
    trainingTypeId,
    memberId,
  } = filters;

  return (latestRows ?? []).filter((row) => {
    if (memberId && row.memberId !== memberId) return false;
    if (status && row.status !== status) return false;
    if (planId && row.planId !== planId) return false;
    if (shiftId && row.shiftId !== shiftId) return false;
    if (trainingTypeId && row.trainingTypeId !== trainingTypeId) return false;
    return true;
  });
}

/**
 * Membership history for detail views: always newest MS-##### first
 * (e.g. MS-00014 before MS-00013), regardless of which row is "Viewing".
 */
export function orderMembershipHistory(historyRows) {
  return [...(historyRows ?? [])].sort((a, b) =>
    compareMembershipRecency(b, a)
  );
}

/**
 * Sort latest rows for the management board (newest first) and optionally page.
 */
export function paginateMembershipRows(rows, options = {}) {
  const sorted = [...(rows ?? [])].sort(
    (a, b) => compareMembershipRecency(b, a)
  );

  const total = sorted.length;
  const pageSize =
    options.pageSize != null && Number(options.pageSize) > 0
      ? Number(options.pageSize)
      : null;
  const page =
    options.page != null && Number(options.page) > 0
      ? Number(options.page)
      : 1;

  if (!pageSize) {
    return {
      items: sorted,
      meta: {
        total,
        page: 1,
        pageSize: total || 0,
        totalPages: 1,
      },
    };
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: sorted.slice(start, start + pageSize),
    meta: {
      total,
      page: safePage,
      pageSize,
      totalPages,
    },
  };
}

/**
 * Dashboard counts derived only from each member's latest membership.
 */
export function summarizeLatestMembershipStats(latestRows, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(startOfToday);
  endOfToday.setDate(endOfToday.getDate() + 1);
  const expiringCutoff = new Date(now);
  expiringCutoff.setDate(expiringCutoff.getDate() + 7);

  let activeMemberships = 0;
  let expiredMemberships = 0;
  let expiringSoon = 0;
  let todayRegistrations = 0;

  for (const row of latestRows ?? []) {
    if (row.status === "ACTIVE") {
      activeMemberships += 1;
      const expiry = new Date(row.expiryDate);
      if (expiry >= now && expiry <= expiringCutoff) {
        expiringSoon += 1;
      }
    } else if (row.status === "EXPIRED") {
      expiredMemberships += 1;
    }

    const created = new Date(row.createdAt);
    if (created >= startOfToday && created < endOfToday) {
      todayRegistrations += 1;
    }
  }

  return {
    activeMemberships,
    expiredMemberships,
    expiringSoon,
    todayRegistrations,
  };
}
