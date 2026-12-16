import type { DiscountType } from "@/api/types";

/** Timezone-safe month add for date-only membership fields (UTC calendar). */
export function addMonthsIso(start: string, months: number) {
  const raw = start.trim();
  const base = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00.000Z`)
    : new Date(raw);
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const day = base.getUTCDate();
  const targetMonthIndex = month + Number(months);
  const endProbe = new Date(Date.UTC(year, targetMonthIndex + 1, 0));
  const clampedDay = Math.min(day, endProbe.getUTCDate());
  return new Date(Date.UTC(year, targetMonthIndex, clampedDay))
    .toISOString()
    .slice(0, 10);
}

export function calcPricing(params: {
  monthlyPrice: number;
  durationMonths: number;
  discountType?: DiscountType | "";
  discountValue?: number;
}) {
  const monthly = round2(params.monthlyPrice);
  const subtotal = round2(monthly * params.durationMonths);
  let discountAmount = 0;

  if (params.discountType && params.discountValue && params.discountValue > 0) {
    if (params.discountType === "FIXED") {
      discountAmount = round2(Math.min(params.discountValue, subtotal));
    } else {
      const pct = Math.min(100, Math.max(0, params.discountValue));
      discountAmount = round2((subtotal * pct) / 100);
    }
  }

  const totalAmount = round2(Math.max(0, subtotal - discountAmount));
  return { monthly, subtotal, discountAmount, totalAmount };
}

export function paymentStatusLabel(
  total: number,
  paid: number
): "UNPAID" | "PARTIAL" | "PAID" {
  if (paid <= 0) return "UNPAID";
  if (paid >= round2(total)) return "PAID";
  return "PARTIAL";
}

function round2(n: number) {
  return Number(n.toFixed(2));
}