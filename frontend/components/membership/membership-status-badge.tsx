import type { MembershipStatus, PaymentStatus } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const membershipStyles: Record<MembershipStatus, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  PENDING: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  EXPIRED: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  SUSPENDED: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  CANCELLED: "bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
};

const paymentStyles: Record<PaymentStatus, string> = {
  PAID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PARTIAL: "bg-amber-50 text-amber-800 border-amber-200",
  UNPAID: "bg-red-50 text-red-700 border-red-200",
};

function normalizeMembershipStatus(status: MembershipStatus): "ACTIVE" | "EXPIRED" {
  if (status === "EXPIRED") return "EXPIRED";
  return "ACTIVE";
}

export function MembershipStatusBadge({
  status,
  className,
}: {
  status: MembershipStatus;
  className?: string;
}) {
  const normalized = normalizeMembershipStatus(status);
  return (
    <Badge
      variant="secondary"
      className={cn("font-medium capitalize", membershipStyles[normalized], className)}
    >
      {normalized.toLowerCase()}
    </Badge>
  );
}

export function PaymentStatusBadge({
  status,
  className,
}: {
  status: PaymentStatus;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn("font-medium", paymentStyles[status], className)}>
      {status === "PARTIAL" ? "Partially paid" : status.toLowerCase()}
    </Badge>
  );
}