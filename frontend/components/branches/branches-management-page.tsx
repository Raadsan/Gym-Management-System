"use client";

import * as React from "react";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { branchApi, userApi } from "@/api";
import type {
  Branch,
  BranchDetailStats,
  BranchStats,
  GymUser,
  RecordStatus,
} from "@/api/types";
import { BranchStatsCards } from "@/components/branches/branch-stats-cards";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { RecordStatusBadge } from "@/components/gym-setup/record-status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatDateOnly,
  todayDateInputValue,
  toDateInputValue,
} from "@/lib/format-date";
import { recordStatusOptions } from "@/lib/form-options";

type FormMode = "create" | "edit" | "view";

export function BranchesManagementPage() {
  const [rows, setRows] = React.useState<Branch[]>([]);
  const [stats, setStats] = React.useState<BranchStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [statsLoading, setStatsLoading] = React.useState(true);
  const [total, setTotal] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");

  const [managers, setManagers] = React.useState<GymUser[]>([]);

  const [formOpen, setFormOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<FormMode>("create");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [detail, setDetail] = React.useState<Branch | null>(null);
  const [detailStats, setDetailStats] = React.useState<BranchDetailStats | null>(null);

  const [branchName, setBranchName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [city, setCity] = React.useState("");
  const [managerId, setManagerId] = React.useState("");
  const [openingDate, setOpeningDate] = React.useState("");
  const [status, setStatus] = React.useState<RecordStatus>("ACTIVE");
  const [description, setDescription] = React.useState("");

  React.useEffect(() => {
    const t = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [searchDebounced, statusFilter, pageSize]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setStatsLoading(true);
    try {
      const params: Record<string, string | number> = {
        page: pageIndex + 1,
        pageSize,
      };
      if (searchDebounced) params.search = searchDebounced;
      if (statusFilter !== "ALL") params.status = statusFilter;

      const [list, st] = await Promise.all([
        branchApi.list(params),
        branchApi.stats(),
      ]);
      setRows(list.items);
      setTotal(list.meta.total);
      setStats(st);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load branches");
    } finally {
      setLoading(false);
      setStatsLoading(false);
    }
  }, [pageIndex, pageSize, searchDebounced, statusFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    void userApi
      .list({ status: "ACTIVE", pageSize: 100 })
      .then((res) => setManagers(res.items))
      .catch(() => {});
  }, []);

  function resetForm() {
    setBranchName("");
    setPhone("");
    setEmail("");
    setAddress("");
    setCity("");
    setManagerId("");
    setOpeningDate(todayDateInputValue());
    setStatus("ACTIVE");
    setDescription("");
    setDetail(null);
    setDetailStats(null);
    setActiveId(null);
  }

  function openCreate() {
    resetForm();
    setFormMode("create");
    setFormOpen(true);
  }

  async function openBranch(id: string, mode: FormMode) {
    try {
      const [branch, branchStats] = await Promise.all([
        branchApi.getById(id),
        mode === "view" ? branchApi.detailStats(id).catch(() => null) : Promise.resolve(null),
      ]);
      setActiveId(id);
      setDetail(branch);
      setDetailStats(branchStats);
      setBranchName(branch.branchName);
      setPhone(branch.phone);
      setEmail(branch.email ?? "");
      setAddress(branch.address);
      setCity(branch.city);
      setManagerId(branch.managerId ?? "");
      setOpeningDate(toDateInputValue(branch.openingDate));
      setStatus(branch.status);
      setDescription(branch.description ?? "");
      setFormMode(mode);
      setFormOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load branch");
    }
  }

  async function saveForm() {
    if (formMode === "view") return;
    if (!branchName.trim() || !phone.trim() || !address.trim() || !city.trim() || !openingDate) {
      toast.error("Complete all required fields");
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error("Enter a valid email address");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        branchName: branchName.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
        address: address.trim(),
        city: city.trim(),
        managerId: managerId || null,
        openingDate,
        status,
        description: description.trim() || null,
      };

      if (formMode === "create") {
        await branchApi.create(payload);
        toast.success("Branch registered");
      } else if (formMode === "edit" && activeId) {
        const updated = await branchApi.update(activeId, payload);
        setDetail(updated);
        toast.success("Branch updated");
      }
      setFormOpen(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(row: Branch) {
    const next: RecordStatus = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const msg =
      next === "INACTIVE"
        ? `Deactivate ${row.branchName}? New operations should not use inactive branches.`
        : `Activate ${row.branchName}?`;
    if (!window.confirm(msg)) return;
    try {
      await branchApi.setStatus(row.id, next);
      toast.success("Status updated");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Status update failed");
    }
  }

  async function remove(row: Branch) {
    if (
      !window.confirm(
        `Delete branch ${row.branchName}? If it has related records, deletion will be blocked.`
      )
    ) {
      return;
    }
    try {
      await branchApi.delete(row.id);
      toast.success("Branch deleted");
      await load();
    } catch (e) {
      toast.error(
        e instanceof Error
          ? e.message
          : "Cannot delete this branch. Deactivate it instead."
      );
    }
  }

  const columns = React.useMemo<GymDataTableColumn<Branch>[]>(
    () => [
      {
        id: "code",
        header: "Branch code",
        accessor: (r) => r.branchCode,
        headerClassName: "w-[10%]",
      },
      {
        id: "name",
        header: "Branch name",
        accessor: (r) => r.branchName,
        headerClassName: "w-[14%]",
      },
      {
        id: "phone",
        header: "Phone",
        accessor: (r) => r.phone,
        headerClassName: "w-[10%]",
      },
      {
        id: "city",
        header: "City",
        accessor: (r) => r.city,
        headerClassName: "w-[10%]",
      },
      {
        id: "manager",
        header: "Manager",
        accessor: (r) => r.manager?.fullName ?? "",
        cell: (r) => r.manager?.fullName ?? "—",
        headerClassName: "w-[12%]",
      },
      {
        id: "opening",
        header: "Opening date",
        accessor: (r) => r.openingDate,
        cell: (r) => formatDateOnly(r.openingDate),
        headerClassName: "w-[10%]",
      },
      {
        id: "status",
        header: "Status",
        accessor: (r) => r.status,
        cell: (r) => <RecordStatusBadge status={r.status} />,
        headerClassName: "w-[8%]",
      },
    ],
    []
  );

  const readOnly = formMode === "view";
  const managerOptions = React.useMemo(() => {
    const list = [...managers];
    if (detail?.manager && !list.some((u) => u.id === detail.manager!.id)) {
      list.unshift({
        id: detail.manager.id,
        fullName: detail.manager.fullName,
        email: detail.manager.email,
        roleId: detail.manager.roleId,
        status: detail.manager.status,
        createdAt: "",
        updatedAt: "",
      });
    }
    return list;
  }, [managers, detail]);

  return (
    <div className="flex flex-col gap-4 p-4 pb-8 lg:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Branch Management
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage gym branches and their operations.
        </p>
      </div>

      <BranchStatsCards stats={stats} loading={statsLoading} />

      <GymDataTable
        title="Branches"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search code, name, phone, or city…"
        searchQuery={search}
        onSearchQueryChange={setSearch}
        addLabel="Add Branch"
        onAdd={openCreate}
        canView
        canEdit
        canToggleStatus
        canDelete
        onView={(r) => void openBranch(r.id, "view")}
        onEdit={(r) => void openBranch(r.id, "edit")}
        onToggleStatus={(r) => void toggleStatus(r)}
        onDelete={(r) => void remove(r)}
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
          <FilterSelect
            value={statusFilter}
            onChange={setStatusFilter}
            allLabel="All branches"
            options={recordStatusOptions}
          />
        }
      />

      <GymFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        size="xl"
        dismissOnOutsideClick={false}
        title={
          formMode === "create"
            ? "Register branch"
            : formMode === "edit"
              ? "Edit branch"
              : "Branch details"
        }
        footer={
          readOnly ? (
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Close
              </Button>
              {activeId ? (
                <>
                  <Button variant="outline" onClick={() => void openBranch(activeId, "edit")}>
                    Edit
                  </Button>
                  {detail ? (
                    <Button variant="outline" onClick={() => void toggleStatus(detail)}>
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
                {saving ? "Saving…" : "Save"}
              </Button>
            </>
          )
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {detail?.branchCode || formMode === "create" ? (
            <Field label="Branch code">
              <Input
                readOnly
                value={detail?.branchCode ?? "Generated on save (e.g. BR-00001)"}
                className="bg-muted/50"
              />
            </Field>
          ) : null}

          <Field label="Branch name" required>
            <Input
              readOnly={readOnly}
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
            />
          </Field>

          <Field label="Phone" required>
            <Input
              readOnly={readOnly}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>

          <Field label="Email">
            <Input
              readOnly={readOnly}
              type="email"
              placeholder="Optional"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>

          <Field label="City" required>
            <Input
              readOnly={readOnly}
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
          </Field>

          <Field label="Opening date" required>
            <Input
              readOnly={readOnly}
              type="date"
              value={openingDate}
              onChange={(e) => setOpeningDate(e.target.value)}
            />
          </Field>

          <Field label="Branch manager">
            <Select
              value={managerId || "NONE"}
              onValueChange={(v) => !readOnly && setManagerId(v === "NONE" ? "" : v)}
              disabled={readOnly}
            >
              <SelectTrigger className="h-10 w-full">
                <SelectValue placeholder="No manager">
                  {(selected) => {
                    if (!selected || selected === "NONE") return "No manager";
                    return managerOptions.find((u) => u.id === selected)?.fullName ?? null;
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">No manager</SelectItem>
                {managerOptions.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.fullName}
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

          <div className="sm:col-span-2">
            <Field label="Address" required>
              <Input
                readOnly={readOnly}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Description">
              <textarea
                readOnly={readOnly}
                rows={3}
                placeholder="Optional"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 read-only:bg-muted/50"
              />
            </Field>
          </div>
        </div>

        {readOnly && detailStats ? (
          <section className="mt-6 rounded-xl border bg-muted/30 p-4">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Branch statistics
            </p>
            {!detailStats.linked ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Operational counts are not linked for this branch yet.
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                Attendance tracking is not available yet, so today&apos;s attendance stays at zero.
              </p>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Stat label="Total members" value={detailStats.totalMembers} />
              <Stat label="Active memberships" value={detailStats.activeMemberships} />
              <Stat label="Total trainers" value={detailStats.totalTrainers} />
              <Stat label="Total employees" value={detailStats.totalEmployees} />
              <Stat label="Today's attendance" value={detailStats.todayAttendance} />
              <Stat label="Today's payments" value={detailStats.todayPayments} />
            </div>
          </section>
        ) : null}
      </GymFormDialog>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-background px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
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
