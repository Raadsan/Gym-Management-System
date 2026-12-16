"use client";

import * as React from "react";
import { toast } from "sonner";

import { branchApi, memberBiometricApi } from "@/api";
import type { Branch } from "@/api/types";
import type {
  AvailableDevice,
  DeviceUserOption,
  MemberBiometricRegistration,
  RegistrationStats,
} from "@/api/biometric/memberBiometricApi";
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

export function MemberBiometricPage() {
  const [rows, setRows] = React.useState<MemberBiometricRegistration[]>([]);
  const [stats, setStats] = React.useState<RegistrationStats | null>(null);
  const [branches, setBranches] = React.useState<Branch[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [total, setTotal] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");
  const [branchFilter, setBranchFilter] = React.useState("ALL");
  const [deviceFilter, setDeviceFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [filterDevices, setFilterDevices] = React.useState<AvailableDevice[]>([]);

  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<"edit" | "view">("view");
  const [active, setActive] = React.useState<MemberBiometricRegistration | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [deviceId, setDeviceId] = React.useState("");
  const [deviceUserId, setDeviceUserId] = React.useState("");
  const [deviceUsers, setDeviceUsers] = React.useState<DeviceUserOption[]>([]);
  const [deviceUserNote, setDeviceUserNote] = React.useState("");

  React.useEffect(() => {
    const timer = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [searchDebounced, branchFilter, deviceFilter, statusFilter, pageSize]);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = {
        page: pageIndex + 1,
        pageSize,
      };
      if (searchDebounced) params.search = searchDebounced;
      if (branchFilter !== "ALL") params.branchId = branchFilter;
      if (deviceFilter !== "ALL") params.deviceId = deviceFilter;
      if (statusFilter !== "ALL") params.status = statusFilter;
      const [list, summary] = await Promise.all([
        memberBiometricApi.list(params),
        memberBiometricApi.stats(),
      ]);
      setRows(list.items);
      setTotal(list.meta.total);
      setStats(summary);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load registrations");
    } finally {
      setLoading(false);
    }
  }, [pageIndex, pageSize, searchDebounced, branchFilter, deviceFilter, statusFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    void branchApi.list({ status: "ACTIVE", pageSize: 100 }).then((res) => setBranches(res.items)).catch(() => {});
    void memberBiometricApi.availableDevices().then(setFilterDevices).catch(() => {});
  }, []);

  React.useEffect(() => {
    if (!open || !deviceId || mode === "view") return;
    void memberBiometricApi
      .deviceUsers(deviceId)
      .then((result) => {
        setDeviceUsers(result.users);
        setDeviceUserNote(result.note ?? "");
      })
      .catch((error) => {
        setDeviceUsers([]);
        setDeviceUserNote(error instanceof Error ? error.message : "Could not read device users");
      });
  }, [open, deviceId, mode]);

  function openExisting(row: MemberBiometricRegistration, next: "edit" | "view") {
    setMode(next);
    setActive(row);
    setDeviceId(row.deviceId);
    setDeviceUserId(row.deviceUserId);
    setErrors({});
    setOpen(true);
  }

  async function save() {
    if (mode !== "edit" || !active) return;
    if (!deviceUserId.trim()) {
      setErrors({ deviceUserId: "Device user ID is required" });
      return;
    }
    setSaving(true);
    try {
      await memberBiometricApi.update(active.id, { deviceUserId });
      toast.success("Registration updated");
      setOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(row: MemberBiometricRegistration) {
    const next = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await memberBiometricApi.updateStatus(row.id, next);
      toast.success(next === "ACTIVE" ? "Registration activated" : "Registration deactivated");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Status update failed");
    }
  }

  async function remove(row: MemberBiometricRegistration) {
    if (!window.confirm("Delete this biometric link? History should be deactivated instead.")) return;
    try {
      await memberBiometricApi.remove(row.id);
      toast.success("Registration deleted");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    }
  }

  const tight = "whitespace-nowrap px-3";
  const columns: GymDataTableColumn<MemberBiometricRegistration>[] = [
    { id: "code", header: "Member code", headerClassName: tight, cellClassName: tight, accessor: (row) => row.member.memberCode },
    { id: "name", header: "Member name", headerClassName: tight, cellClassName: tight, accessor: (row) => row.member.fullName },
    { id: "phone", header: "Phone", headerClassName: tight, cellClassName: tight, accessor: (row) => row.member.phone },
    {
      id: "branch",
      header: "Branch",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => row.member.branch?.branchName ?? "",
      cell: (row) => row.member.branch?.branchName ?? "—",
    },
    { id: "device", header: "Device", headerClassName: tight, cellClassName: tight, accessor: (row) => row.device.name },
    { id: "deviceUser", header: "Device user ID", headerClassName: tight, cellClassName: tight, accessor: (row) => row.deviceUserId },
    {
      id: "enrolled",
      header: "Enrollment date",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => row.enrolledAt,
      cell: (row) => formatStamp(row.enrolledAt),
    },
    {
      id: "status",
      header: "Status",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => row.status,
      cell: (row) => <RecordStatusBadge status={row.status} />,
    },
  ];

  return (
    <div className="flex flex-col gap-6 p-4 lg:p-6">
      <GymDataTable
        title="Member Biometrics"
        description="Fingerprint registrations created during membership enrollment."
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        loading={loading}
        searchPlaceholder="Search name, code, or phone"
        searchQuery={search}
        onSearchQueryChange={setSearch}
        canView
        canEdit
        canToggleStatus
        canDelete
        onView={(row) => openExisting(row, "view")}
        onEdit={(row) => openExisting(row, "edit")}
        onToggleStatus={(row) => void toggle(row)}
        onDelete={(row) => void remove(row)}
        serverPagination={{
          total,
          pageIndex,
          pageSize,
          onPageIndexChange: setPageIndex,
          onPageSizeChange: setPageSize,
        }}
        emptyMessage="No biometric registrations yet."
        tableMinWidth="72rem"
        footerStats={
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Total Registrations", stats?.total],
              ["Active Registrations", stats?.active],
              ["Inactive Registrations", stats?.inactive],
              ["Registered Members", stats?.registeredMembers],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl border bg-white p-4">
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="mt-1 text-2xl font-semibold">{value ?? "—"}</p>
              </div>
            ))}
          </div>
        }
        toolbar={
          <>
            <FilterSelect
              value={branchFilter}
              onChange={setBranchFilter}
              allLabel="All branches"
              options={branches.map((branch) => ({ value: branch.id, label: branch.branchName }))}
            />
            <FilterSelect
              value={deviceFilter}
              onChange={setDeviceFilter}
              allLabel="All devices"
              options={filterDevices.map((device) => ({ value: device.id, label: device.name }))}
            />
            <FilterSelect
              value={statusFilter}
              onChange={setStatusFilter}
              allLabel="All statuses"
              options={[
                { value: "ACTIVE", label: "Active" },
                { value: "INACTIVE", label: "Inactive" },
              ]}
            />
          </>
        }
      />

      <GymFormDialog
        open={open}
        onOpenChange={setOpen}
        size="lg"
        title={mode === "edit" ? "Edit registration" : "Registration details"}
        description="The device user ID is the ID stored on the fingerprint device."
        footer={
          mode === "view" ? null : (
            <Button disabled={saving} onClick={() => void save()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          )
        }
      >
        {mode === "view" && active ? (
          <div className="grid gap-2 text-sm">
            <p><strong>Member:</strong> {active.member.memberCode} · {active.member.fullName}</p>
            <p><strong>Phone:</strong> {active.member.phone}</p>
            <p><strong>Gender:</strong> {active.member.gender}</p>
            <p><strong>Branch:</strong> {active.member.branch?.branchName}</p>
            <p><strong>Device:</strong> {active.device.name} · {active.device.serialNumber}</p>
            <p><strong>Model:</strong> {active.device.deviceModel}</p>
            <p><strong>Device user ID:</strong> {active.deviceUserId}</p>
            <p><strong>Address:</strong> {active.device.ipAddress ?? "—"}:{active.device.port}</p>
            <p><strong>Connection:</strong> {active.device.connectionStatus}</p>
            <p><strong>Enrolled:</strong> {formatStamp(active.enrolledAt)}</p>
            <p><strong>Created:</strong> {formatStamp(active.createdAt)}</p>
            <p><strong>Updated:</strong> {formatStamp(active.updatedAt)}</p>
            <p><strong>Status:</strong> {active.status}</p>
          </div>
        ) : (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">
              {active?.member.fullName} on {active?.device.name}. Member and device cannot be changed here.
            </p>
            <Field label="Device user ID" error={errors.deviceUserId}>
              {deviceUsers.length > 0 ? (
                <Select value={deviceUserId} onValueChange={(value) => setDeviceUserId(value ?? "")}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select device user">
                      {(selected) => {
                        const user = deviceUsers.find((item) => item.userId === selected);
                        if (!user) return selected || "Select device user";
                        return user.name ? `${user.userId} · ${user.name}` : user.userId;
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {deviceUsers.map((user) => (
                      <SelectItem key={user.userId} value={user.userId}>
                        {user.userId}{user.name ? ` · ${user.name}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input value={deviceUserId} onChange={(event) => setDeviceUserId(event.target.value)} />
              )}
            </Field>
            {deviceUserNote ? <p className="text-sm text-amber-700">{deviceUserNote}</p> : null}
          </div>
        )}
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
  onChange: (value: string) => void;
  allLabel: string;
  options: { label: string; value: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 min-w-[8.5rem] max-w-[12rem] rounded-lg bg-background text-xs" aria-label={allLabel}>
        <SelectValue placeholder={allLabel}>
          {(selected) => {
            if (!selected || selected === "ALL") return allLabel;
            return options.find((option) => option.value === selected)?.label ?? allLabel;
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="ALL">{allLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function formatStamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <Label>{label}</Label>
      {children}
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
