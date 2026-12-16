"use client";

import * as React from "react";
import { RefreshCwIcon, FingerprintIcon } from "lucide-react";
import { toast } from "sonner";

import { branchApi, membershipApi } from "@/api";
import type { MembershipBoardRow, MembershipStats } from "@/api/types";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { MembershipDetailDialog } from "@/components/membership/membership-detail-dialog";
import { MembershipRegistrationWizard } from "@/components/membership/membership-registration-wizard";
import { FingerprintEnrollPanel } from "@/components/biometric/fingerprint-enroll-panel";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import {
  MembershipStatusBadge,
} from "@/components/membership/membership-status-badge";
import { MembershipStatsCards } from "@/components/membership/membership-stats-cards";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { genderOptions, membershipStatusOptions } from "@/lib/form-options";
import { membershipPlanApi, shiftApi, trainingTypeApi } from "@/api";
import type { EnrollmentState } from "@/api/biometric/enrollmentApi";

function hasBiometricTemplate(row: MembershipBoardRow) {
  return row.enrollmentStatus === "ENROLLED";
}

/** Internal restore hold — never shown as a UI status label. */
function awaitsRestore(row: MembershipBoardRow) {
  return (
    row.restoreRequiredUntilVerified === true ||
    row.deviceTemplateState === "REMOVED"
  );
}

function isBiometricAuthorized(row: MembershipBoardRow) {
  return row.biometricStatus === "ENROLLED";
}

/** Canonical two-state label only — never Enrolling/Failed/Restore*. */
function biometricLabel(row: MembershipBoardRow) {
  return row.biometricStatus === "ENROLLED" ? "Enrolled" : "Disabled";
}

function canOfferEnrollment(row: MembershipBoardRow) {
  if (typeof row.canEnrollFingerprint === "boolean") {
    return row.canEnrollFingerprint;
  }
  // Fail-closed fallback if older API payload omits the field.
  if (hasBiometricTemplate(row) || awaitsRestore(row)) return false;
  return (
    row.status === "ACTIVE" &&
    row.paymentStatus === "PAID" &&
    (row.remainingBalance ?? 0) <= 0
  );
}

export function MembershipManagementPage() {
  const [rows, setRows] = React.useState<MembershipBoardRow[]>([]);
  const [stats, setStats] = React.useState<MembershipStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [statsLoading, setStatsLoading] = React.useState(true);

  const [genderFilter, setGenderFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [planFilter, setPlanFilter] = React.useState("ALL");
  const [trainingFilter, setTrainingFilter] = React.useState("ALL");
  const [shiftFilter, setShiftFilter] = React.useState("ALL");
  const [branchFilter, setBranchFilter] = React.useState("ALL");

  const [planOptions, setPlanOptions] = React.useState<{ id: string; name: string }[]>([]);
  const [trainingOptions, setTrainingOptions] = React.useState<{ id: string; name: string }[]>([]);
  const [shiftOptions, setShiftOptions] = React.useState<{ id: string; name: string }[]>([]);
  const [branchOptions, setBranchOptions] = React.useState<{ id: string; name: string }[]>([]);

  const [wizardOpen, setWizardOpen] = React.useState(false);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [detailOpen, setDetailOpen] = React.useState(false);

  const [editOpen, setEditOpen] = React.useState(false);
  const [editMembershipId, setEditMembershipId] = React.useState<string | null>(null);
  const [enrollRow, setEnrollRow] = React.useState<MembershipBoardRow | null>(null);
  /** Operational enroll progress — never written into biometricStatus. */
  const [enrollBusyByMember, setEnrollBusyByMember] = React.useState<
    Record<string, boolean>
  >({});

  const load = React.useCallback(async () => {
    setLoading(true);
    setStatsLoading(true);
    try {
      const params: Record<string, string> = {};
      if (genderFilter !== "ALL") params.gender = genderFilter;
      if (statusFilter !== "ALL") params.status = statusFilter;
      if (planFilter !== "ALL") params.planId = planFilter;
      if (trainingFilter !== "ALL") params.trainingTypeId = trainingFilter;
      if (shiftFilter !== "ALL") params.shiftId = shiftFilter;
      if (branchFilter !== "ALL") params.branchId = branchFilter;

      const [list, st] = await Promise.all([
        membershipApi.list(params as never),
        membershipApi.stats(),
      ]);
      setRows(list);
      setStats(st);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
      setStatsLoading(false);
    }
  }, [genderFilter, statusFilter, planFilter, trainingFilter, shiftFilter, branchFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    (async () => {
      try {
        const [plans, types, shifts, branches] = await Promise.all([
          membershipPlanApi.list(),
          trainingTypeApi.list(),
          shiftApi.list(),
          branchApi.list({ pageSize: 100 }),
        ]);
        setPlanOptions(plans.map((p) => ({ id: p.id, name: p.name })));
        setTrainingOptions(types.map((t) => ({ id: t.id, name: t.name })));
        setShiftOptions(shifts.map((s) => ({ id: s.id, name: s.name })));
        setBranchOptions(branches.items.map((b) => ({ id: b.id, name: b.branchName })));
      } catch {
        /* filters optional */
      }
    })();
  }, []);

  const columns = React.useMemo<GymDataTableColumn<MembershipBoardRow>[]>(
    () => [
      // Kept for search only — shown on View details dialog.
      {
        id: "memberCode",
        header: "Code",
        accessor: (r) => r.memberCode ?? "",
        hidden: true,
      },
      {
        id: "membershipNumber",
        header: "Membership",
        accessor: (r) => r.membershipNumber ?? "",
        hidden: true,
      },
      {
        id: "fullName",
        header: "Name",
        accessor: (r) => r.fullName ?? "",
        headerClassName: "w-[13rem]",
        cellClassName: "whitespace-nowrap",
        cell: (r) => (
          <span className="whitespace-nowrap" title={r.fullName ?? undefined}>
            {r.fullName ?? "—"}
          </span>
        ),
      },
      {
        id: "phone",
        header: "Phone",
        accessor: (r) => r.phone ?? "",
        headerClassName: "w-[7rem]",
        cellClassName: "whitespace-nowrap",
      },
      {
        id: "gender",
        header: "Gender",
        accessor: (r) => r.gender ?? "",
        cell: (r) => (r.gender === "MALE" ? "Male" : "Female"),
        headerClassName: "w-[4.5rem]",
      },
      {
        id: "branch",
        header: "Branch",
        accessor: (r) => r.branchName ?? r.member?.branch?.branchName ?? "",
        cell: (r) => r.branchName ?? r.member?.branch?.branchName ?? "—",
        headerClassName: "w-[6.5rem]",
      },
      {
        id: "trainingTypeName",
        header: "Training",
        accessor: (r) => r.trainingTypeName ?? "",
        headerClassName: "w-[7rem]",
      },
      {
        id: "shiftName",
        header: "Shift",
        accessor: (r) => r.shiftName ?? "",
        headerClassName: "w-[5.5rem]",
      },
      {
        id: "expiryDate",
        header: "Expiry",
        accessor: (r) => r.expiryDate,
        cell: (r) => r.expiryDate.slice(0, 10),
        headerClassName: "w-[6.5rem]",
      },
      {
        id: "paidAmount",
        header: "Paid",
        accessor: (r) => String(r.paidAmount ?? 0),
        cell: (r) => `$${(r.paidAmount ?? 0).toFixed(2)}`,
        headerClassName: "w-[4.5rem]",
      },
      {
        id: "status",
        header: "Status",
        accessor: (r) => r.status,
        cell: (r) => <MembershipStatusBadge status={r.status} />,
        headerClassName: "w-[5.5rem]",
      },
      {
        id: "biometricStatus",
        header: "Biometric status",
        accessor: (r) => biometricLabel(r),
        cell: (r) => {
          const label = biometricLabel(r);
          const tone =
            label === "Enrolled"
              ? "bg-[#062175]/10 text-[#062175]"
              : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
          const title =
            label === "Disabled"
              ? awaitsRestore(r)
                ? "Disabled — automatic fingerprint restore pending (do not re-enroll)"
                : r.enrollmentBlockReason === "MAPPING_UNKNOWN_DEVICE_STATE"
                  ? "Disabled — device template state unknown (verification required)"
                  : "Biometric authorization disabled"
              : "Fingerprint present and biometric authorization enabled";
          return (
            <span
              className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${tone}`}
              title={title}
            >
              {label}
            </span>
          );
        },
        headerClassName: "w-[7.5rem]",
      },
    ],
    []
  );

  function openEditMembership(row: MembershipBoardRow) {
    setEditMembershipId(row.id);
    setEditOpen(true);
  }

  async function removeMembership(row: MembershipBoardRow) {
    const who = row.fullName?.trim() || row.memberCode || "this member";
    if (
      !window.confirm(
        `Delete membership for ${who}? This removes its payments and renewals. The member profile is kept.`
      )
    ) {
      return;
    }
    try {
      await membershipApi.delete(row.id);
      toast.success("Membership deleted");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <MembershipStatsCards stats={stats} loading={statsLoading} />

      <GymDataTable
        title="Membership"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        showRowNumber={false}
        tableMinWidth="980px"
        searchPlaceholder="Search name, code, or phone…"
        addLabel="New Membership"
        onAdd={() => setWizardOpen(true)}
        canView
        canEdit
        canDelete
        onDelete={(r) => void removeMembership(r)}
        onView={(r) => {
          setDetailId(r.id);
          setDetailOpen(true);
        }}
        editAriaLabel="Edit membership"
        onEdit={(r) => openEditMembership(r)}
        extraActions={(row) => {
          if (hasBiometricTemplate(row)) {
            if (isBiometricAuthorized(row)) {
              return (
                <span
                  className="inline-flex size-8 items-center justify-center rounded-md border border-[#062175]/20 bg-[#062175]/10 text-[#062175]"
                  title="Enrolled · Biometric authorization enabled"
                  aria-label="Fingerprint enrolled and enabled"
                >
                  <FingerprintIcon className="size-4" />
                </span>
              );
            }
            return (
              <span
                className="inline-flex size-8 items-center justify-center rounded-md border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                title={
                  awaitsRestore(row)
                    ? "Disabled · Do not re-enroll; automatic restore pending"
                    : "Disabled · Fingerprint authorization off"
                }
                aria-label="Biometric disabled"
              >
                <FingerprintIcon className="size-4" />
              </span>
            );
          }
          const busy = Boolean(enrollBusyByMember[row.memberId]);
          if (!canOfferEnrollment(row)) {
            return (
              <span
                title={
                  row.enrollmentBlockReason
                    ? `Enrollment blocked (${row.enrollmentBlockReason})`
                    : "Fingerprint enrollment unavailable"
                }
              >
                <button
                  type="button"
                  disabled
                  className="inline-flex size-8 cursor-not-allowed items-center justify-center rounded-md border border-border bg-muted text-muted-foreground opacity-60"
                  aria-label="Fingerprint enrollment unavailable"
                >
                  <FingerprintIcon className="size-4" />
                </button>
              </span>
            );
          }
          return (
            <button
              type="button"
              onClick={() => setEnrollRow(row)}
              disabled={busy}
              className="relative inline-flex size-8 items-center justify-center rounded-md border border-violet-200 bg-violet-50 text-violet-700 transition-colors hover:bg-violet-100 disabled:opacity-60"
              aria-label="Enroll fingerprint"
              title={busy ? "Enrollment in progress…" : "Enroll fingerprint"}
            >
              <FingerprintIcon className="size-4" />
              {busy ? (
                <span className="absolute -right-1 -top-1 size-2 animate-pulse rounded-full bg-sky-500" />
              ) : null}
            </button>
          );
        }}
        headerAction={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-10"
              onClick={() => void load()}
            >
              <RefreshCwIcon className="size-4" />
              Refresh
            </Button>
          </div>
        }
        toolbar={
          <>
            <FilterSelect
              value={genderFilter}
              onChange={setGenderFilter}
              allLabel="All gender"
              options={genderOptions}
            />
            <FilterSelect
              value={statusFilter}
              onChange={setStatusFilter}
              allLabel="All status"
              options={membershipStatusOptions}
            />
            <FilterSelect
              value={planFilter}
              onChange={setPlanFilter}
              allLabel="All plan"
              options={planOptions.map((p) => ({ label: p.name, value: p.id }))}
            />
            <FilterSelect
              value={trainingFilter}
              onChange={setTrainingFilter}
              allLabel="All training"
              options={trainingOptions.map((t) => ({ label: t.name, value: t.id }))}
            />
            <FilterSelect
              value={shiftFilter}
              onChange={setShiftFilter}
              allLabel="All shift"
              options={shiftOptions.map((s) => ({ label: s.name, value: s.id }))}
            />
            <FilterSelect
              value={branchFilter}
              onChange={setBranchFilter}
              allLabel="All branches"
              options={branchOptions.map((b) => ({ label: b.name, value: b.id }))}
            />
          </>
        }
      />

      <MembershipRegistrationWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        onSuccess={() => void load()}
      />

      <MembershipRegistrationWizard
        open={editOpen}
        onOpenChange={(open) => {
          setEditOpen(open);
          if (!open) setEditMembershipId(null);
        }}
        editMembershipId={editMembershipId}
        onSuccess={() => void load()}
      />

      <MembershipDetailDialog
        membershipId={detailId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        onMembershipIdChange={setDetailId}
        onListRefresh={() => void load()}
      />

      <GymFormDialog
        open={enrollRow != null}
        onOpenChange={(open) => {
          if (!open) setEnrollRow(null);
        }}
        size="lg"
        dismissOnOutsideClick={false}
        title="Fingerprint enrollment"
        description={
          enrollRow
            ? `${enrollRow.fullName ?? "Member"} · ${enrollRow.memberCode ?? ""}`
            : undefined
        }
      >
        {enrollRow ? (
          <div className="flex flex-col gap-4">
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Plan</dt>
                <dd className="font-medium">{enrollRow.planName ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Membership</dt>
                <dd className="font-medium">
                  {enrollRow.startDate.slice(0, 10)} → {enrollRow.expiryDate.slice(0, 10)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Total / Paid / Balance</dt>
                <dd className="font-medium">
                  ${enrollRow.totalAmount} / ${(enrollRow.paidAmount ?? 0).toFixed(2)} / $
                  {(enrollRow.remainingBalance ?? 0).toFixed(2)}
                </dd>
              </div>
            </dl>
            <FingerprintEnrollPanel
              memberId={enrollRow.memberId}
              memberName={enrollRow.fullName ?? "Member"}
              memberCode={enrollRow.memberCode}
              onStateChange={(state: EnrollmentState | "idle") => {
                const memberId = enrollRow.memberId;
                const active =
                  state === "connecting" ||
                  state === "waiting_for_finger" ||
                  state === "processing";
                setEnrollBusyByMember((current) => {
                  if (active) return { ...current, [memberId]: true };
                  const next = { ...current };
                  delete next[memberId];
                  return next;
                });
                if (state === "completed") void load();
              }}
            />
          </div>
        ) : null}
      </GymFormDialog>

    </div>
  );
}

function FilterSelect({
  value,
  onChange,
  allLabel,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  allLabel: string;
  options: { label: string; value: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className="h-9 min-w-[8.5rem] max-w-[11rem] rounded-lg bg-background text-xs"
        aria-label={allLabel}
      >
        <SelectValue placeholder={allLabel}>
          {(selected) => {
            if (!selected || selected === "ALL") return allLabel;
            return options.find((o) => o.value === selected)?.label ?? allLabel;
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="ALL">{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}