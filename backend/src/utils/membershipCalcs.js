const D = (n) => Number(Number(n).toFixed(2));

/**
 * Normalize a start/expiry input to a stable UTC calendar midnight.
 * Date-only strings ("YYYY-MM-DD") and local midnights all become YYYY-MM-DDT00:00:00.000Z
 * so month arithmetic does not depend on the host timezone.
 */
export function toMembershipCalendarDate(value) {
  if (value == null || value === "") {
    throw new Error("Membership date is required");
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [y, m, d] = value.trim().split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) {
    throw new Error("Invalid membership date");
  }
  return new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
}

/**
 * Add whole months using UTC calendar arithmetic (timezone-safe).
 * Jan 31 + 1 month → Feb 28/29 (clamped), not a shifted local-day surprise.
 */
export function addMonths(startDate, months) {
  const start = toMembershipCalendarDate(startDate);
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth();
  const day = start.getUTCDate();
  const targetMonthIndex = month + Number(months);
  const endProbe = new Date(Date.UTC(year, targetMonthIndex + 1, 0));
  const clampedDay = Math.min(day, endProbe.getUTCDate());
  return new Date(Date.UTC(year, targetMonthIndex, clampedDay));
}

export function calcPricing({
  monthlyPrice,
  durationMonths,
  discountType,
  discountValue,
}) {
  const monthly = D(monthlyPrice);
  const subtotal = D(monthly * durationMonths);
  let discountAmount = 0;

  if (discountType && discountValue != null && Number(discountValue) > 0) {
    if (discountType === "FIXED") {
      discountAmount = D(Math.min(Number(discountValue), subtotal));
    } else if (discountType === "PERCENTAGE") {
      const pct = Math.min(100, Math.max(0, Number(discountValue)));
      discountAmount = D((subtotal * pct) / 100);
    }
  }

  const totalAmount = D(Math.max(0, subtotal - discountAmount));
  return { monthlyPrice: monthly, subtotal, discountAmount, totalAmount };
}

export function paymentStatus(totalAmount, paidAmount) {
  const total = D(totalAmount);
  const paid = D(paidAmount);
  if (paid <= 0) return "UNPAID";
  if (paid >= total) return "PAID";
  return "PARTIAL";
}

export function sumPayments(payments) {
  if (!payments?.length) return 0;
  return D(payments.reduce((n, p) => n + Number(p.amount), 0));
}

/** Active while today (UTC calendar) is on or before expiry date; expired after expiry day. */
export function resolveMembershipStatus({ expiryDate, now = new Date() }) {
  const today = toMembershipCalendarDate(now);
  const expiry = toMembershipCalendarDate(expiryDate);
  if (today.getTime() > expiry.getTime()) return "EXPIRED";
  return "ACTIVE";
}
