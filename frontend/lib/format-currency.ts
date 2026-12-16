/** USD display — matches membership tables ($X.XX). */
export function formatUsd(amount: string | number | null | undefined) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "—";
  return `$${n.toFixed(2)}`;
}

export function parseUsdInput(
  value: string
): { ok: true; value: string } | { ok: false; message: string } {
  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: false, message: "Monthly salary is required" };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, message: "Enter a valid amount (up to 2 decimal places)" };
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, message: "Salary cannot be negative" };
  }
  return { ok: true, value: n.toFixed(2) };
}