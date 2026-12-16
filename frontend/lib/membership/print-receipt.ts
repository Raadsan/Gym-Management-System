import type { MembershipBoardRow } from "@/api/types";

export function printMembershipReceipt(row: MembershipBoardRow) {
  const html = `
<!DOCTYPE html>
<html>
<head><title>Receipt ${row.memberCode ?? ""}</title>
<style>
  body { font-family: system-ui, sans-serif; padding: 24px; max-width: 480px; margin: 0 auto; }
  h1 { font-size: 18px; margin: 0 0 8px; }
  .muted { color: #666; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 14px; }
  td { padding: 6px 0; vertical-align: top; }
  .total { font-weight: 600; border-top: 1px solid #ddd; padding-top: 8px; }
</style>
</head>
<body>
  <h1>Alpha Gym</h1>
  <p class="muted">Membership receipt</p>
  <table>
    <tr><td>Member</td><td>${row.fullName ?? ""} (${row.memberCode ?? ""})</td></tr>
    <tr><td>Phone</td><td>${row.phone ?? ""}</td></tr>
    <tr><td>Plan</td><td>${row.planName ?? ""}</td></tr>
    <tr><td>Training</td><td>${row.trainingTypeName ?? ""}</td></tr>
    <tr><td>Shift</td><td>${row.shiftName ?? ""}</td></tr>
    <tr><td>Period</td><td>${row.startDate?.slice(0, 10)} → ${row.expiryDate?.slice(0, 10)}</td></tr>
    <tr class="total"><td>Total</td><td>$${row.totalAmount}</td></tr>
    <tr><td>Paid</td><td>$${(row.paidAmount ?? 0).toFixed(2)}</td></tr>
    <tr><td>Balance</td><td>$${(row.remainingBalance ?? 0).toFixed(2)}</td></tr>
  </table>
  <p class="muted" style="margin-top:24px">Thank you.</p>
</body>
</html>`;
  const w = window.open("", "_blank", "width=520,height=640");
  if (!w) return;
  w.document.write(html);
  w.document.close();
  w.focus();
  w.print();
}