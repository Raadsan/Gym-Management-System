import { createHash } from "node:crypto";
import { compareMembershipSelection } from "../../membership/membership-latest.helper.js";

export const ATTENDANCE_TIMEZONE = process.env.ATTENDANCE_TIMEZONE || "Africa/Mogadishu";

const DENIAL_RANK = {
  PAYMENT_INCOMPLETE: 1,
  MEMBERSHIP_SUSPENDED: 2,
  MEMBERSHIP_CANCELLED: 3,
  MEMBERSHIP_PENDING: 4,
  MEMBERSHIP_NOT_STARTED: 5,
  MEMBERSHIP_EXPIRED: 6,
};

export function calendarDate(value, timeZone = ATTENDANCE_TIMEZONE) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value instanceof Date ? value : new Date(value));
}

export function attendanceDateValue(scannedAt, timeZone = ATTENDANCE_TIMEZONE) {
  return new Date(`${calendarDate(scannedAt, timeZone)}T00:00:00.000Z`);
}

export function dayBounds(ymd, timeZone = ATTENDANCE_TIMEZONE) {
  const start = zonedStart(ymd, timeZone);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

export function addCalendarDays(ymd, days, timeZone = ATTENDANCE_TIMEZONE) {
  const { start } = dayBounds(ymd, timeZone);
  return calendarDate(new Date(start.getTime() + days * 24 * 60 * 60 * 1000 + 12 * 60 * 60 * 1000), timeZone);
}

export function weekRange(ymd, timeZone = ATTENDANCE_TIMEZONE) {
  const midday = new Date(dayBounds(ymd, timeZone).start.getTime() + 12 * 60 * 60 * 1000);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(midday);
  const index = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[weekday] ?? 0;
  const dateFrom = addCalendarDays(ymd, -index, timeZone);
  return { dateFrom, dateTo: addCalendarDays(dateFrom, 6, timeZone) };
}

export function eachDate(dateFrom, dateTo, timeZone = ATTENDANCE_TIMEZONE) {
  const dates = [];
  let cursor = dateFrom;
  while (cursor <= dateTo) {
    dates.push(cursor);
    cursor = addCalendarDays(cursor, 1, timeZone);
  }
  return dates;
}

export function moneyCents(value) {
  return Math.round(Number(value || 0) * 100);
}

export function sumPaymentCents(payments) {
  if (!payments?.length) return 0;
  return payments.reduce((total, payment) => total + moneyCents(payment.amount), 0);
}

/**
 * MembershipPayment has no status column. Every stored payment row is a confirmed payment.
 * @returns {null | string} null means this membership may allow entry
 */
export function classifyMembership(membership, today, timeZone = ATTENDANCE_TIMEZONE) {
  const status = membership.status;
  if (status === "PENDING") return "MEMBERSHIP_PENDING";
  if (status === "SUSPENDED") return "MEMBERSHIP_SUSPENDED";
  if (status === "CANCELLED") return "MEMBERSHIP_CANCELLED";
  if (status === "EXPIRED") return "MEMBERSHIP_EXPIRED";
  if (status !== "ACTIVE") return "MEMBERSHIP_NOT_FOUND";

  const start = calendarDate(membership.startDate, timeZone);
  const expiry = calendarDate(membership.expiryDate, timeZone);
  if (today < start) return "MEMBERSHIP_NOT_STARTED";
  if (today > expiry) return "MEMBERSHIP_EXPIRED";

  const total = moneyCents(membership.totalAmount);
  const paid = sumPaymentCents(membership.payments);
  if (Math.max(total - paid, 0) > 0) return "PAYMENT_INCOMPLETE";
  return null;
}

export function chooseMembership(memberships, scannedAt, timeZone = ATTENDANCE_TIMEZONE) {
  if (!memberships?.length) {
    return { membership: null, denialReason: "MEMBERSHIP_NOT_FOUND", balanceCents: 0, paidCents: 0 };
  }
  const today = calendarDate(scannedAt, timeZone);
  const at = scannedAt instanceof Date ? scannedAt : new Date(scannedAt);
  const ranked = memberships.map((membership) => ({
    membership,
    denialReason: classifyMembership(membership, today, timeZone),
    paidCents: sumPaymentCents(membership.payments),
    totalCents: moneyCents(membership.totalAmount),
  }));
  const allowed = ranked.filter((row) => row.denialReason == null);
  if (allowed.length) {
    // Prefer the same "current membership" ranking used by the board / lifecycle.
    allowed.sort((a, b) => {
      const bySelection = compareMembershipSelection(b.membership, a.membership, at);
      if (bySelection !== 0) return bySelection;
      return new Date(b.membership.expiryDate) - new Date(a.membership.expiryDate);
    });
    return { ...allowed[0], balanceCents: 0 };
  }
  ranked.sort((a, b) => {
    const rank = (DENIAL_RANK[a.denialReason] ?? 9) - (DENIAL_RANK[b.denialReason] ?? 9);
    if (rank !== 0) return rank;
    const bySelection = compareMembershipSelection(b.membership, a.membership, at);
    if (bySelection !== 0) return bySelection;
    return new Date(b.membership.expiryDate) - new Date(a.membership.expiryDate);
  });
  const chosen = ranked[0];
  return {
    ...chosen,
    balanceCents: Math.max(chosen.totalCents - chosen.paidCents, 0),
  };
}

/**
 * Canonical punch identity: device + deviceUserId + timestamp.
 * userSn is omitted so RT (no userSn) and poll/getAttendances (has userSn) share one key.
 * Two scans in the same second for the same user still collapse to one event.
 */
export function buildEventKey(deviceId, record) {
  const scannedAt = new Date(record.recordTime);
  const identity = [
    deviceId,
    String(record.deviceUserId ?? "").trim(),
    scannedAt.toISOString(),
  ].join("|");
  return createHash("sha256").update(identity).digest("hex");
}

/**
 * Pre-RT key format that included userSn. Used only to detect historical rows
 * so poll does not re-authorize punches already stored under the old hash.
 */
export function buildLegacyEventKey(deviceId, record) {
  const scannedAt = new Date(record.recordTime);
  const identity = [
    deviceId,
    String(record.deviceUserId ?? "").trim(),
    record.userSn == null ? "" : String(record.userSn),
    scannedAt.toISOString(),
  ].join("|");
  return createHash("sha256").update(identity).digest("hex");
}

/**
 * Ordered keys to look up an existing punch (canonical first, then legacy if different).
 */
export function eventKeysForRecord(deviceId, record) {
  const canonical = buildEventKey(deviceId, record);
  const legacy = buildLegacyEventKey(deviceId, record);
  return legacy === canonical ? [canonical] : [canonical, legacy];
}

function zonedStart(ymd, timeZone) {
  const utcGuess = new Date(`${ymd}T00:00:00.000Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(utcGuess);
  const pick = (type) => parts.find((part) => part.type === type)?.value;
  const asUtc = Date.UTC(pick("year"), Number(pick("month")) - 1, pick("day"), pick("hour"), pick("minute"), pick("second"));
  return new Date(utcGuess.getTime() - (asUtc - utcGuess.getTime()));
}
