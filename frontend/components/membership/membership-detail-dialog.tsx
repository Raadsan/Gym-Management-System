"use client";

import * as React from "react";
import { toast } from "sonner";

import { membershipApi } from "@/api";
import type { Membership } from "@/api/types";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { MembershipRenewalDialog } from "@/components/membership/membership-renewal-dialog";
import { MembershipStatusBadge, PaymentStatusBadge } from "@/components/membership/membership-status-badge";
import { Button } from "@/components/ui/button";
import { printMembershipReceipt } from "@/lib/membership/print-receipt";
import { FingerprintEnrollPanel } from "@/components/biometric/fingerprint-enroll-panel";

export function MembershipDetailDialog({
  membershipId,
  open,
  onOpenChange,
  onMembershipIdChange,
  onListRefresh,
}: {
  membershipId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMembershipIdChange?: (id: string) => void;
  onListRefresh?: () => void;
}) {
  const [data, setData] = React.useState<Membership | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [renewOpen, setRenewOpen] = React.useState(false);
  const restorePollRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const stopRestorePoll = React.useCallback(() => {
    if (restorePollRef.current) {
      clearInterval(restorePollRef.current);
      restorePollRef.current = null;
    }
  }, []);

  const loadDetail = React.useCallback(
    (id: string, { quiet = false }: { quiet?: boolean } = {}) => {
      if (!quiet) setLoading(true);
      return membershipApi
        .getById(id)
        .then((detail) => {
          setData(detail);
          // Backend may resolve to the member's current valid membership.
          if (detail?.id && detail.id !== id) {
            onMembershipIdChange?.(detail.id);
          }
          return detail;
        })
        .catch((e) => {
          if (!quiet) {
            toast.error(e instanceof Error ? e.message : "Failed to load");
          }
          return null;
        })
        .finally(() => {
          if (!quiet) setLoading(false);
        });
    },
    [onMembershipIdChange]
  );

  const startRestorePoll = React.useCallback(
    (id: string) => {
      stopRestorePoll();
      let ticks = 0;
      restorePollRef.current = setInterval(() => {
        ticks += 1;
        void loadDetail(id, { quiet: true }).then((detail) => {
          const stillPending =
            detail?.restoreRequiredUntilVerified === true ||
            detail?.deviceTemplateState === "REMOVED";
          if (!stillPending) {
            stopRestorePoll();
            onListRefresh?.();
            if (detail?.biometricStatus === "ENROLLED") {
              toast.success("Fingerprint restored — biometric enabled");
            }
          } else if (ticks >= 30) {
            stopRestorePoll();
            toast.message("Biometric still disabled", {
              description:
                "Membership can be ACTIVE while fingerprint access stays disabled until restore verifies.",
            });
          }
        });
      }, 2000);
    },
    [loadDetail, onListRefresh, stopRestorePoll]
  );

  React.useEffect(() => {
    if (!open || !membershipId) return;
    loadDetail(membershipId);
    return () => stopRestorePoll();
  }, [open, membershipId, loadDetail, stopRestorePoll]);

  const row = data;
  const history = row?.membershipHistory ?? [];
  const isCurrent = (id: string) => id === row?.id;

  return (
    <>
      <GymFormDialog
        open={open}
        onOpenChange={onOpenChange}
        size="xl"
        title="Membership details"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-3">
            {row ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => printMembershipReceipt(row as never)}
              >
                Print receipt
              </Button>
            ) : null}
            {row ? (
              <Button type="button" onClick={() => setRenewOpen(true)}>
                Renew
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        }
      >
        {loading || !row ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-6 text-sm">
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                Member
              </h3>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Item label="Code" value={row.memberCode ?? row.member?.memberCode} />
                <Item label="Name" value={row.fullName ?? row.member?.fullName} />
                <Item label="Phone" value={row.phone ?? row.member?.phone} />
                <Item label="Gender" value={row.gender ?? row.member?.gender} />
                <Item
                  label="Branch"
                  value={
                    row.branchName ??
                    row.member?.branch?.branchName ??
                    "—"
                  }
                />
              </dl>
            </section>
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                Current membership
              </h3>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Item label="Number" value={row.membershipNumber ?? "—"} />
                <Item label="Plan" value={row.planName ?? row.plan?.name} />
                <Item label="Training" value={row.trainingTypeName ?? row.trainingType?.name} />
                <Item label="Shift" value={row.shiftName ?? row.shift?.name} />
                <Item label="Duration" value={`${row.durationMonths} months`} />
                <Item label="Start" value={formatDate(row.startDate)} />
                <Item label="Expiry" value={formatDate(row.expiryDate)} />
                <Item label="Monthly (snapshot)" value={`$${row.monthlyPrice}`} />
                <Item label="Total" value={`$${row.totalAmount}`} />
                <Item label="Paid" value={`$${(row.paidAmount ?? 0).toFixed(2)}`} />
                <Item label="Balance" value={`$${(row.remainingBalance ?? 0).toFixed(2)}`} />
                <div>
                  <dt className="text-muted-foreground">Status</dt>
                  <dd className="mt-1 flex flex-wrap gap-2">
                    <MembershipStatusBadge status={row.status} />
                    {row.paymentStatus ? (
                      <PaymentStatusBadge status={row.paymentStatus} />
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Biometric</dt>
                  <dd className="mt-1 flex flex-wrap gap-2">
                    <span
                      className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${
                        row.biometricStatus === "ENROLLED"
                          ? "bg-[#062175]/10 text-[#062175]"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                      }`}
                      title={
                        row.biometricStatus === "ENROLLED"
                          ? "Fingerprint present and biometric authorization enabled"
                          : row.restoreRequiredUntilVerified ||
                              row.deviceTemplateState === "REMOVED"
                            ? "Disabled — automatic restore pending (do not re-enroll)"
                            : "Biometric authorization disabled"
                      }
                    >
                      {row.biometricStatus === "ENROLLED"
                        ? "Enrolled"
                        : "Disabled"}
                    </span>
                  </dd>
                </div>
              </dl>
            </section>
            {row.memberId && row.canEnrollFingerprint === true ? (
              <FingerprintEnrollPanel
                memberId={row.memberId}
                memberName={row.member?.fullName ?? "Member"}
                memberCode={row.member?.memberCode}
              />
            ) : null}
            {row.payments?.length ? (
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                  Payment history
                </h3>
                <ul className="divide-y rounded-lg border">
                  {row.payments.map((p) => (
                    <li key={p.id} className="flex justify-between px-3 py-2">
                      <span>
                        {formatDate(p.paymentDate)} · {p.paymentMethod}
                      </span>
                      <span className="font-medium">${p.amount}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {history.length > 0 ? (
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                  Membership history
                </h3>
                <ul className="divide-y rounded-lg border">
                  {history.map((h) => (
                    <li
                      key={h.id}
                      className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${
                        isCurrent(h.id) ? "bg-muted/40" : ""
                      }`}
                    >
                      <span>
                        {h.membershipNumber ?? "—"} · {h.planName ?? "Plan"} ·{" "}
                        {formatDate(h.startDate)} → {formatDate(h.expiryDate)}
                      </span>
                      <span className="flex items-center gap-2">
                        <MembershipStatusBadge status={h.status} />
                        {isCurrent(h.id) ? (
                          <span className="text-xs font-medium text-primary">Viewing</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </GymFormDialog>

      <MembershipRenewalDialog
        open={renewOpen}
        onOpenChange={setRenewOpen}
        source={row}
        onSuccess={(renewed) => {
          onMembershipIdChange?.(renewed.id);
          void loadDetail(renewed.id).then((detail) => {
            onListRefresh?.();
            const restorePending =
              detail?.restoreRequiredUntilVerified === true ||
              detail?.deviceTemplateState === "REMOVED" ||
              renewed.restoreRequiredUntilVerified === true ||
              renewed.biometricRestore?.enqueued === true;
            if (restorePending) {
              startRestorePoll(detail?.id ?? renewed.id);
            }
          });
        }}
      />
    </>
  );
}

function Item({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground">{value ?? "—"}</dd>
    </div>
  );
}

function formatDate(iso: string) {
  return iso.slice(0, 10);
}