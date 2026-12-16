"use client";

import * as React from "react";
import { FingerprintIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { branchApi, shiftApi, trainerApi, trainingTypeApi } from "@/api";
import type { EnrollmentState } from "@/api/biometric/enrollmentApi";
import type { Branch, Gender, RecordStatus, Shift, Trainer, TrainerStats, TrainingType } from "@/api/types";
import { TrainerFingerprintEnrollPanel } from "@/components/biometric/trainer-fingerprint-enroll-panel";
import { BranchSelect } from "@/components/branches/branch-select";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { GymConfirmDialog } from "@/components/gym/gym-confirm-dialog";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { RecordStatusBadge } from "@/components/gym-setup/record-status-badge";
import { TrainerStatsCards } from "@/components/trainers/trainer-stats-cards";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { genderOptions, recordStatusOptions, weekDayOptions } from "@/lib/form-options";
import { formatUsd, parseUsdInput } from "@/lib/format-currency";
import { formatTime12h } from "@/lib/gym-setup/format";
import { TRAINER_COACH_TRAINING_SLUG } from "@/lib/trainer-constants";

type FormMode = "create" | "edit" | "view" | "shift";

type ConfirmState = {
  title: string;
  description: string;
  confirmLabel: string;
  tone: "default" | "danger";
  run: () => Promise<void>;
};

function biometricLabel(row: Trainer) {
  if (row.biometricStatus === "ENROLLED") return "Enabled";
  if (row.biometricStatus === "DISABLED") return "Disabled";
  return "Not enrolled";
}

export function TrainersManagementPage() {
  const [rows, setRows] = React.useState<Trainer[]>([]);
  const [stats, setStats] = React.useState<TrainerStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [statsLoading, setStatsLoading] = React.useState(true);
  const [total, setTotal] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");

  const [genderFilter, setGenderFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [shiftFilter, setShiftFilter] = React.useState("ALL");
  const [branchFilter, setBranchFilter] = React.useState("ALL");

  const [coachTraining, setCoachTraining] = React.useState<TrainingType | null>(null);
  const [shiftOptions, setShiftOptions] = React.useState<Shift[]>([]);
  const [allShifts, setAllShifts] = React.useState<Shift[]>([]);
  const [branchOptions, setBranchOptions] = React.useState<Branch[]>([]);

  const [formOpen, setFormOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<FormMode>("create");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [gender, setGender] = React.useState<Gender | "">("");
  const [branchId, setBranchId] = React.useState("");
  const [shiftIds, setShiftIds] = React.useState<string[]>([]);
  const [status, setStatus] = React.useState<RecordStatus>("ACTIVE");
  const [salary, setSalary] = React.useState("");
  const [detail, setDetail] = React.useState<Trainer | null>(null);

  const [enrollOpen, setEnrollOpen] = React.useState(false);
  const [enrollTrainer, setEnrollTrainer] = React.useState<Trainer | null>(null);
  const [fingerprintDone, setFingerprintDone] = React.useState(false);
  const [confirmState, setConfirmState] = React.useState<ConfirmState | null>(null);
  const [confirming, setConfirming] = React.useState(false);

  function askConfirm(next: ConfirmState) {
    setConfirmState(next);
  }

  async function runConfirm() {
    if (!confirmState) return;
    setConfirming(true);
    try {
      await confirmState.run();
      setConfirmState(null);
    } finally {
      setConfirming(false);
    }
  }

  React.useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [searchDebounced, genderFilter, statusFilter, shiftFilter, branchFilter, pageSize]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setStatsLoading(true);
    try {
      const params: Record<string, string | number> = {
        page: pageIndex + 1,
        pageSize,
      };
      if (searchDebounced) params.search = searchDebounced;
      if (genderFilter !== "ALL") params.gender = genderFilter;
      if (statusFilter !== "ALL") params.status = statusFilter;
      if (shiftFilter !== "ALL") params.shiftId = shiftFilter;
      if (branchFilter !== "ALL") params.branchId = branchFilter;

      const [list, st] = await Promise.all([
        trainerApi.list(params),
        trainerApi.stats(),
      ]);
      setRows(list.items);
      setTotal(list.meta.total);
      setStats(st);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load trainers");
    } finally {
      setLoading(false);
      setStatsLoading(false);
    }
  }, [
    pageIndex,
    pageSize,
    searchDebounced,
    genderFilter,
    statusFilter,
    shiftFilter,
    branchFilter,
  ]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    (async () => {
      try {
        const [types, shifts, branches] = await Promise.all([
          trainingTypeApi.list({ status: "ACTIVE" }),
          shiftApi.list({ status: "ACTIVE" }),
          branchApi.list({ pageSize: 100 }),
        ]);
        const coach = types.find((t) => t.slug === TRAINER_COACH_TRAINING_SLUG) ?? null;
        setCoachTraining(coach);
        setAllShifts(shifts);
        setShiftOptions(shifts);
        setBranchOptions(branches.items);
      } catch {
        /* optional */
      }
    })();
  }, []);

  const filteredShifts = React.useMemo(
    () => (gender ? allShifts.filter((s) => s.gender === gender) : []),
    [allShifts, gender]
  );

  const selectedShifts = React.useMemo(
    () => filteredShifts.filter((s) => shiftIds.includes(s.id)),
    [filteredShifts, shiftIds]
  );

  function toggleShift(id: string, on: boolean) {
    setShiftIds((prev) =>
      on ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((x) => x !== id)
    );
  }

  function resetForm() {
    setFullName("");
    setPhone("");
    setGender("");
    setBranchId("");
    setShiftIds([]);
    setStatus("ACTIVE");
    setSalary("");
    setDetail(null);
    setActiveId(null);
  }

  function openCreate() {
    resetForm();
    setFormMode("create");
    setFormOpen(true);
  }

  async function openTrainer(id: string, mode: FormMode) {
    try {
      const t = await trainerApi.getById(id);
      setActiveId(id);
      setDetail(t);
      setFullName(t.fullName);
      setPhone(t.phone);
      setGender(t.gender);
      setBranchId(t.branchId ?? "");
      setShiftIds(t.shiftIds ?? t.shifts?.map((s) => s.id) ?? []);
      setStatus(t.status);
      setSalary(t.salary != null ? String(t.salary) : "");
      setFormMode(mode);
      setFormOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load trainer");
    }
  }

  async function saveForm() {
    if (formMode === "view") return;
    if (!fullName.trim() || !phone.trim() || !gender || !branchId || shiftIds.length === 0) {
      toast.error("Complete all required fields");
      return;
    }
    if (formMode !== "shift" && !coachTraining) {
      toast.error('Active "Coach Training" type is missing. Check Gym Setup → Training Types.');
      return;
    }
    let salaryValue: string | undefined;
    if (formMode !== "shift") {
      const parsed = parseUsdInput(salary);
      if (!parsed.ok) {
        toast.error(parsed.message);
        return;
      }
      salaryValue = parsed.value;
    }
    setSaving(true);
    try {
      if (formMode === "shift" && activeId) {
        setSaving(false);
        askConfirm({
          title: "Apply shift changes",
          description: `Apply these shift changes for ${fullName.trim() || "this trainer"}?`,
          confirmLabel: "Apply",
          tone: "default",
          run: async () => {
            try {
              await trainerApi.changeShift(activeId, shiftIds);
              toast.success("Shifts updated");
              setFormOpen(false);
              await load();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Save failed");
            }
          },
        });
        return;
      } else if (formMode === "create") {
        const created = await trainerApi.create({
          fullName: fullName.trim(),
          phone: phone.trim(),
          gender,
          branchId,
          shiftIds,
          salary: salaryValue!,
          status,
        });
        toast.success("Trainer registered");
        setFormOpen(false);
        await load();
        if (created.status === "ACTIVE") {
          setFingerprintDone(false);
          setEnrollTrainer(created);
          setEnrollOpen(true);
        }
        return;
      } else if (formMode === "edit" && activeId) {
        const previous = rows.find((r) => r.id === activeId) ?? detail;
        const hasFingerprint =
          previous?.biometricStatus === "ENROLLED" ||
          previous?.biometricStatus === "DISABLED";
        const statusChanged = previous && previous.status !== status;
        const applyUpdate = async () => {
          try {
            const updated = await trainerApi.update(activeId, {
              fullName: fullName.trim(),
              phone: phone.trim(),
              gender,
              branchId,
              shiftIds,
              salary: salaryValue!,
              status,
            });
            setDetail(updated);
            toast.success(
              statusChanged && hasFingerprint && status === "INACTIVE"
                ? "Trainer updated — fingerprint remove queued"
                : statusChanged && hasFingerprint && status === "ACTIVE"
                  ? "Trainer updated — fingerprint restore queued"
                  : "Trainer updated"
            );
            setFormOpen(false);
            await load();
            if (statusChanged && hasFingerprint) {
              window.setTimeout(() => void load(), 4000);
            }
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Save failed");
            throw e;
          }
        };

        if (statusChanged && hasFingerprint && status === "INACTIVE") {
          setSaving(false);
          askConfirm({
            title: "Deactivate trainer",
            description: `Deactivate ${fullName.trim()}? Their fingerprint will be removed from the device (backup kept for restore).`,
            confirmLabel: "Deactivate",
            tone: "danger",
            run: applyUpdate,
          });
          return;
        }
        if (
          statusChanged &&
          hasFingerprint &&
          status === "ACTIVE" &&
          previous?.status === "INACTIVE"
        ) {
          setSaving(false);
          askConfirm({
            title: "Activate trainer",
            description: `Activate ${fullName.trim()}? Their fingerprint will be restored to the device.`,
            confirmLabel: "Activate",
            tone: "default",
            run: applyUpdate,
          });
          return;
        }

        await applyUpdate();
        return;
      }
      setFormOpen(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function toggleStatus(row: Trainer) {
    const next: RecordStatus = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const hasFingerprint =
      row.biometricStatus === "ENROLLED" || row.biometricStatus === "DISABLED";
    const deactivating = next === "INACTIVE";
    askConfirm({
      title: deactivating ? "Deactivate trainer" : "Activate trainer",
      description: deactivating
        ? hasFingerprint
          ? `Deactivate ${row.fullName}? Their fingerprint will be removed from the device (backup kept for restore).`
          : `Deactivate ${row.fullName}? They cannot be assigned to new work while inactive.`
        : hasFingerprint
          ? `Activate ${row.fullName}? Their fingerprint will be restored to the device.`
          : `Activate ${row.fullName}?`,
      confirmLabel: deactivating ? "Deactivate" : "Activate",
      tone: deactivating ? "danger" : "default",
      run: async () => {
        try {
          await trainerApi.setStatus(row.id, next);
          toast.success(
            deactivating && hasFingerprint
              ? "Status updated — fingerprint remove queued"
              : !deactivating && hasFingerprint
                ? "Status updated — fingerprint restore queued"
                : "Status updated"
          );
          await load();
          if (hasFingerprint) {
            window.setTimeout(() => void load(), 4000);
          }
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Status update failed");
        }
      },
    });
  }

  function openEnroll(row: Trainer) {
    if (row.status !== "ACTIVE") {
      toast.error("Activate the trainer before enrolling a fingerprint");
      return;
    }
    setFingerprintDone(false);
    setEnrollTrainer(row);
    setEnrollOpen(true);
  }

  function finishEnrollDialog(nextOpen: boolean) {
    setEnrollOpen(nextOpen);
    if (!nextOpen) {
      setEnrollTrainer(null);
      void load();
    }
  }

  function remove(row: Trainer) {
    askConfirm({
      title: "Delete trainer",
      description: `Delete trainer ${row.fullName}? This cannot be undone.`,
      confirmLabel: "Delete",
      tone: "danger",
      run: async () => {
        try {
          await trainerApi.delete(row.id);
          toast.success("Trainer deleted");
          await load();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Delete failed");
        }
      },
    });
  }

  const columns = React.useMemo<GymDataTableColumn<Trainer>[]>(
    () => [
      { id: "code", header: "Code", accessor: (r) => r.trainerCode, headerClassName: "w-[8%]" },
      { id: "name", header: "Name", accessor: (r) => r.fullName, headerClassName: "w-[11%]" },
      { id: "phone", header: "Phone", accessor: (r) => r.phone, headerClassName: "w-[9%]" },
      {
        id: "gender",
        header: "Gender",
        accessor: (r) => r.gender,
        cell: (r) => (r.gender === "MALE" ? "Male" : "Female"),
        headerClassName: "w-[7%]",
      },
      {
        id: "salary",
        header: "Monthly salary",
        accessor: (r) => r.salary,
        cell: (r) => formatUsd(r.salary),
        headerClassName: "w-[9%]",
      },
      {
        id: "training",
        header: "Training",
        accessor: (r) => r.trainingType?.name ?? "",
        headerClassName: "w-[9%]",
      },
      {
        id: "branch",
        header: "Branch",
        accessor: (r) => r.branch?.branchName ?? "",
        cell: (r) => r.branch?.branchName ?? "—",
        headerClassName: "w-[9%]",
      },
      {
        id: "shift",
        header: "Shifts",
        accessor: (r) => (r.shifts ?? []).map((s) => s.name).join(", "),
        cell: (r) =>
          r.shifts?.length ? (
            <span className="block leading-5">
              {r.shifts.map((s) => s.name).join(", ")}
            </span>
          ) : (
            "—"
          ),
        headerClassName: "w-[14%]",
      },
      {
        id: "status",
        header: "Status",
        accessor: (r) => r.status,
        cell: (r) => <RecordStatusBadge status={r.status} />,
        headerClassName: "w-[8%]",
      },
      {
        id: "biometricStatus",
        header: "Biometric",
        accessor: (r) => biometricLabel(r),
        cell: (r) => {
          const label = biometricLabel(r);
          const tone =
            label === "Enabled"
              ? "bg-[#062175]/10 text-[#062175]"
              : label === "Disabled"
                ? "bg-amber-100 text-amber-800"
                : "bg-muted text-muted-foreground";
          return (
            <span
              className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${tone}`}
            >
              {label}
            </span>
          );
        },
        headerClassName: "w-[9%]",
      },
    ],
    []
  );

  const readOnly = formMode === "view";
  const shiftOnly = formMode === "shift";

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <TrainerStatsCards stats={stats} loading={statsLoading} />

      <GymDataTable
        title="Trainers"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search code, name, or phone…"
        searchQuery={search}
        onSearchQueryChange={setSearch}
        addLabel="Register trainer"
        onAdd={openCreate}
        canView
        canEdit
        canChangeShift
        canToggleStatus
        canDelete
        onView={(r) => void openTrainer(r.id, "view")}
        onEdit={(r) => void openTrainer(r.id, "edit")}
        onChangeShift={(r) => void openTrainer(r.id, "shift")}
        onToggleStatus={(r) => void toggleStatus(r)}
        onDelete={(r) => void remove(r)}
        extraActions={(r) => {
          const enrolled = r.biometricStatus === "ENROLLED";
          const canEnroll =
            r.status === "ACTIVE" &&
            (r.canEnrollFingerprint === true ||
              r.biometricStatus === "NOT_ENROLLED" ||
              !r.biometricStatus);
          if (enrolled) {
            return (
              <button
                type="button"
                className="inline-flex size-8 items-center justify-center rounded-md border border-[#062175]/30 bg-[#062175]/10 text-[#062175]"
                aria-label="Fingerprint enrolled and enabled"
                title="Fingerprint enabled"
                disabled
              >
                <FingerprintIcon className="size-4" />
              </button>
            );
          }
          if (canEnroll) {
            return (
              <button
                type="button"
                onClick={() => openEnroll(r)}
                className="inline-flex size-8 items-center justify-center rounded-md border border-violet-200 bg-violet-50 text-violet-700 transition-colors hover:bg-violet-100"
                aria-label="Enroll fingerprint"
                title="Enroll fingerprint"
              >
                <FingerprintIcon className="size-4" />
              </button>
            );
          }
          return (
            <button
              type="button"
              className="inline-flex size-8 items-center justify-center rounded-md border border-amber-200 bg-amber-50 text-amber-700"
              aria-label="Fingerprint disabled"
              title={
                r.biometricStatus === "DISABLED"
                  ? "Fingerprint disabled — activate trainer to restore"
                  : "Fingerprint enrollment unavailable"
              }
              disabled
            >
              <FingerprintIcon className="size-4" />
            </button>
          );
        }}
        serverPagination={{
          total,
          pageIndex,
          pageSize,
          onPageIndexChange: setPageIndex,
          onPageSizeChange: setPageSize,
        }}
        headerAction={
          <Button variant="outline" size="sm" className="h-10" onClick={() => void load()}>
            <RefreshCwIcon className="size-4" />
            Refresh
          </Button>
        }
        toolbar={
          <>
            <FilterSelect value={genderFilter} onChange={setGenderFilter} allLabel="All gender" options={genderOptions} />
            <FilterSelect value={statusFilter} onChange={setStatusFilter} allLabel="All status" options={recordStatusOptions} />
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
              options={branchOptions.map((b) => ({ label: b.branchName, value: b.id }))}
            />
          </>
        }
      />

      <GymFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        size="xl"
        dismissOnOutsideClick={false}
        title={
          formMode === "create"
            ? "Register trainer"
            : formMode === "edit"
              ? "Edit trainer"
              : formMode === "shift"
                ? "Change shifts"
                : "Trainer details"
        }
        description={
          formMode === "shift"
            ? "Select every shift this trainer covers. Each shift must match their gender."
            : undefined
        }
        footer={
          readOnly ? (
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Close
              </Button>
              {activeId ? (
                <>
                  <Button variant="outline" onClick={() => void openTrainer(activeId, "edit")}>
                    Edit
                  </Button>
                  <Button variant="outline" onClick={() => void openTrainer(activeId, "shift")}>
                    Change shifts
                  </Button>
                  {detail ? (
                    <Button
                      variant="outline"
                      onClick={() => void toggleStatus(detail)}
                    >
                      {detail.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : (
            <>
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button disabled={saving} onClick={() => void saveForm()}>
                {saving ? "Saving…" : shiftOnly ? "Confirm shifts" : "Save"}
              </Button>
            </>
          )
        }
      >
        {shiftOnly && detail?.shifts?.length ? (
          <section className="mb-4 rounded-lg border bg-muted/30 p-4 text-sm">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Current shifts</p>
            {detail.shifts.map((shift) => (
              <ShiftPreview key={shift.id} shift={shift} />
            ))}
          </section>
        ) : null}

        {!shiftOnly ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {detail?.trainerCode ? (
              <p className="text-sm text-muted-foreground sm:col-span-2">Code: {detail.trainerCode}</p>
            ) : null}
            <Field label="Full name" required>
              <Input
                readOnly={readOnly}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </Field>
            <Field label="Phone" required>
              <Input
                readOnly={readOnly}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </Field>
            <Field label="Monthly salary" required>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                  $
                </span>
                <Input
                  readOnly={readOnly}
                  type={readOnly ? "text" : "number"}
                  inputMode="decimal"
                  min={readOnly ? undefined : 0}
                  step={readOnly ? undefined : "0.01"}
                  className="pl-7"
                  placeholder="0.00"
                  value={readOnly ? formatUsd(salary) : salary}
                  onChange={(e) => setSalary(e.target.value)}
                />
              </div>
              {!readOnly ? (
                <p className="text-xs text-muted-foreground">Monthly pay in USD.</p>
              ) : null}
            </Field>
            <Field label="Gender" required>
              <Select
                value={gender}
                onValueChange={(v) => {
                  if (readOnly) return;
                  setGender(v as Gender);
                  setShiftIds((prev) =>
                    prev.filter((id) => allShifts.some((s) => s.id === id && s.gender === v))
                  );
                }}
                disabled={readOnly}
              >
                <SelectTrigger className="h-10 w-full">
                  <SelectValue placeholder="Select gender">
                    {(selected) =>
                      selected
                        ? (genderOptions.find((o) => o.value === selected)?.label ?? null)
                        : null
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {genderOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Status">
              <Select
                value={status}
                onValueChange={(v) => !readOnly && setStatus(v as RecordStatus)}
                disabled={readOnly}
              >
                <SelectTrigger className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {recordStatusOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Branch" required>
              {readOnly ? (
                <Input readOnly value={detail?.branch?.branchName ?? "—"} className="bg-muted/50" />
              ) : (
                <BranchSelect
                  value={branchId}
                  onValueChange={setBranchId}
                  includeBranch={detail?.branch ?? null}
                />
              )}
            </Field>
            {!shiftOnly ? (
              <Field label="Training type">
                <Input
                  readOnly
                  value={coachTraining?.name ?? detail?.trainingType?.name ?? "Coach Training"}
                  className="bg-muted/50"
                />
                <p className="text-xs text-muted-foreground">
                  Trainers are always linked to Coach Training (assigned automatically).
                </p>
              </Field>
            ) : null}
          </div>
        ) : null}

        {!readOnly ? (
          <div className="mt-4 grid gap-4">
            <Field label="Shifts" required>
              {!gender ? (
                <p className="text-sm text-muted-foreground">Select gender first.</p>
              ) : filteredShifts.length === 0 ? (
                <p className="text-sm text-muted-foreground">No active shifts for this gender.</p>
              ) : (
                <ul className="flex flex-row flex-nowrap items-center gap-6 overflow-x-auto rounded-lg border p-3">
                  {filteredShifts.map((shift) => {
                    const checked = shiftIds.includes(shift.id);
                    return (
                      <li key={shift.id} className="flex shrink-0 items-center gap-2.5">
                        <Checkbox
                          id={`shift-${shift.id}`}
                          checked={checked}
                          onCheckedChange={(value) => toggleShift(shift.id, value === true)}
                        />
                        <Label htmlFor={`shift-${shift.id}`} className="grid gap-0.5 font-normal">
                          <span className="font-medium">{shift.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {formatTime12h(shift.startTime)} – {formatTime12h(shift.endTime)}
                          </span>
                        </Label>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                A trainer can cover more than one shift.
              </p>
            </Field>
            {selectedShifts.length ? <ShiftPreviewCard shifts={selectedShifts} /> : null}
          </div>
        ) : detail?.shifts?.length ? (
          <section className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Work assignment</p>
            <p className="mb-3 text-sm font-medium">{detail.trainingType?.name}</p>
            <ShiftPreviewCard shifts={detail.shifts} />
          </section>
        ) : null}
      </GymFormDialog>

      <GymFormDialog
        open={enrollOpen}
        onOpenChange={finishEnrollDialog}
        size="xl"
        dismissOnOutsideClick={false}
        title="Fingerprint enrollment"
        description="Trainer is saved. Place their thumb on the ZKTeco scanner."
        footer={
          <Button type="button" variant="outline" onClick={() => finishEnrollDialog(false)}>
            {fingerprintDone ? "Done" : "Skip for now"}
          </Button>
        }
      >
        {enrollTrainer ? (
          <TrainerFingerprintEnrollPanel
            trainerId={enrollTrainer.id}
            trainerName={enrollTrainer.fullName}
            trainerCode={enrollTrainer.trainerCode}
            onStateChange={(state: EnrollmentState | "idle") => {
              if (state === "completed") {
                setFingerprintDone(true);
                void load();
              }
            }}
          />
        ) : null}
      </GymFormDialog>

      <GymConfirmDialog
        open={Boolean(confirmState)}
        onOpenChange={(open) => {
          if (!open && !confirming) setConfirmState(null);
        }}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        confirmLabel={confirmState?.confirmLabel}
        tone={confirmState?.tone}
        confirming={confirming}
        onConfirm={() => void runConfirm()}
      />
    </div>
  );
}

function ShiftPreviewCard({ shifts }: { shifts: Shift[] }) {
  if (!shifts.length) return null;

  const members = shifts[0]?.gender === "MALE" ? "Male" : "Female";

  return (
    <div className="rounded-lg border bg-muted/40 px-4 py-4 text-sm">
      <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1">
        <PreviewItem label="Members" value={members} />
        <PreviewItem label="Shifts selected" value={String(shifts.length)} />
      </div>
      <div className="overflow-x-auto rounded-md border bg-background/70">
        <table className="w-full min-w-[28rem] text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <tr>
              <th className="px-3 py-2 font-semibold">Shift</th>
              <th className="px-3 py-2 font-semibold">Hours</th>
              <th className="px-3 py-2 font-semibold">Working days</th>
            </tr>
          </thead>
          <tbody>
            {shifts.map((shift) => {
              const days =
                shift.workingDays?.map(
                  (d) => weekDayOptions.find((w) => w.value === d.day)?.label ?? d.day
                ) ?? [];
              return (
                <tr key={shift.id} className="border-b last:border-b-0">
                  <td className="px-3 py-2.5 font-medium text-foreground">{shift.name}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {formatTime12h(shift.startTime)} – {formatTime12h(shift.endTime)}
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {days.length ? days.join(", ") : "No working days"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PreviewItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="mt-1 font-medium text-foreground">{value}</p>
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
      <SelectTrigger className="h-9 min-w-[8.5rem] max-w-[11rem] rounded-lg bg-background text-xs" aria-label={allLabel}>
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

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {children}
    </div>
  );
}