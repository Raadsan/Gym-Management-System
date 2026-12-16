"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { toast } from "sonner";

import { biometricDeviceApi, branchApi } from "@/api";
import type { Branch } from "@/api/types";
import type {
  BiometricDevice,
  DeviceConnectionMode,
  DeviceStats,
} from "@/api/biometric/biometricDeviceApi";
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

const deviceSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    serialNumber: z.string().trim().min(1, "Serial number is required"),
    deviceModel: z.string().trim().min(1, "Model is required"),
    branchId: z.string().min(1, "Branch is required"),
    connectionMode: z.enum(["TCP", "ADMS"]),
    ipAddress: z.string().trim(),
    port: z.coerce.number().int().min(1).max(65535),
  })
  .superRefine((value, ctx) => {
    if (value.connectionMode === "TCP") {
      const ip = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
      if (!ip.test(value.ipAddress)) {
        ctx.addIssue({
          code: "custom",
          path: ["ipAddress"],
          message: "Enter a valid IPv4 address",
        });
      }
    }
  });

function mogadishuStamp(value: string | null | undefined) {
  if (!value) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Mogadishu",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h12",
  }).formatToParts(new Date(value));
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("day")} ${pick("month")} ${pick("year")}, ${pick("hour").padStart(2, "0")}:${pick("minute")} ${pick("dayPeriod").toUpperCase()}`;
}

const emptyForm = {
  name: "",
  serialNumber: "",
  deviceModel: "ZKTeco K40 Pro",
  branchId: "",
  connectionMode: "TCP" as DeviceConnectionMode,
  ipAddress: "",
  port: "4370",
};

export function DevicesManagementPage() {
  const router = useRouter();
  const [rows, setRows] = React.useState<BiometricDevice[]>([]);
  const [stats, setStats] = React.useState<DeviceStats | null>(null);
  const [branches, setBranches] = React.useState<Branch[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [total, setTotal] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");
  const [status, setStatus] = React.useState("ALL");
  const [connectionStatus, setConnectionStatus] = React.useState("ALL");
  const [branchId, setBranchId] = React.useState("ALL");
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<BiometricDevice | null>(null);
  const [form, setForm] = React.useState(emptyForm);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [searchDebounced, status, connectionStatus, branchId, pageSize]);

  const refreshInFlight = React.useRef(false);

  const load = React.useCallback(async (silent = false) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    if (!silent) setLoading(true);
    try {
      const params: Record<string, string | number> = {
        page: pageIndex + 1,
        pageSize,
      };
      if (searchDebounced) params.search = searchDebounced;
      if (status !== "ALL") params.status = status;
      if (connectionStatus !== "ALL") params.connectionStatus = connectionStatus;
      if (branchId !== "ALL") params.branchId = branchId;
      const [list, summary] = await Promise.all([
        biometricDeviceApi.list(params),
        biometricDeviceApi.stats(),
      ]);
      setRows(list.items);
      setTotal(list.meta.total);
      setStats(summary);
    } catch (error) {
      if (!silent) toast.error(error instanceof Error ? error.message : "Failed to load devices");
    } finally {
      refreshInFlight.current = false;
      if (!silent) setLoading(false);
    }
  }, [pageIndex, pageSize, searchDebounced, status, connectionStatus, branchId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void load(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  React.useEffect(() => {
    void branchApi
      .list({ status: "ACTIVE", pageSize: 100 })
      .then((res) => setBranches(res.items))
      .catch(() => {});
  }, []);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setErrors({});
    setOpen(true);
  }

  function openEdit(device: BiometricDevice) {
    setEditing(device);
    setForm({
      name: device.name,
      serialNumber: device.serialNumber,
      deviceModel: device.deviceModel,
      branchId: device.branchId,
      connectionMode: device.connectionMode,
      ipAddress: device.ipAddress ?? "",
      port: String(device.port),
    });
    setErrors({});
    setOpen(true);
  }

  async function save() {
    const parsed = deviceSchema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        next[String(issue.path[0])] = issue.message;
      }
      setErrors(next);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...parsed.data,
        ipAddress: parsed.data.connectionMode === "ADMS" ? null : parsed.data.ipAddress,
      };
      if (editing) {
        await biometricDeviceApi.update(editing.id, payload);
        toast.success("Device updated");
      } else {
        await biometricDeviceApi.create(payload);
        toast.success("Device registered");
      }
      setOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function test(device: BiometricDevice) {
    try {
      const result = await biometricDeviceApi.testConnection(device.id);
      toast.success(
        `Online · users ${result.userCounts ?? "—"} · logs ${result.logCounts ?? "—"}`
      );
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Connection test failed");
      await load();
    }
  }

  async function toggle(device: BiometricDevice) {
    const next = device.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await biometricDeviceApi.updateStatus(device.id, next);
      toast.success(next === "ACTIVE" ? "Device activated" : "Device deactivated");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Status update failed");
    }
  }

  async function remove(device: BiometricDevice) {
    if (!window.confirm(`Delete ${device.name}? Devices with history should be deactivated.`)) {
      return;
    }
    try {
      await biometricDeviceApi.remove(device.id);
      toast.success("Device deleted");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    }
  }

  const columns: GymDataTableColumn<BiometricDevice>[] = [
      { id: "name", header: "Device", accessor: (row) => row.name },
      { id: "serial", header: "Serial", accessor: (row) => row.serialNumber },
      { id: "model", header: "Model", accessor: (row) => row.deviceModel },
      {
        id: "branch",
        header: "Branch",
        accessor: (row) => row.branch?.branchName ?? "",
        cell: (row) => row.branch?.branchName ?? "—",
      },
      {
        id: "ip",
        header: "IP",
        accessor: (row) => row.ipAddress ?? "",
        cell: (row) => row.ipAddress ?? "—",
      },
      { id: "port", header: "Port", accessor: (row) => String(row.port) },
      {
        id: "connection",
        header: "Connection",
        accessor: (row) => row.connectionStatus,
        cell: (row) => (
          <div className="flex items-center gap-2">
            <span>{row.connectionStatus}</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void test(row)}
            >
              Test
            </Button>
          </div>
        ),
      },
      {
        id: "status",
        header: "Status",
        accessor: (row) => row.status,
        cell: (row) => <RecordStatusBadge status={row.status} />,
      },
      {
        id: "seen",
        header: "Last seen",
        accessor: (row) => row.lastSeenAt ?? "",
        cell: (row) => mogadishuStamp(row.lastSeenAt),
      },
      {
        id: "lastSync",
        header: "Last synchronization",
        accessor: (row) => row.lastSyncAt ?? "",
        cell: (row) => mogadishuStamp(row.lastSyncAt),
      },
      {
        id: "lastSuccess",
        header: "Last successful sync",
        accessor: (row) => row.lastSuccessfulSyncAt ?? "",
        cell: (row) => mogadishuStamp(row.lastSuccessfulSyncAt),
      },
      {
        id: "syncResult",
        header: "Sync result",
        accessor: (row) => row.lastSyncStatus ?? "",
        cell: (row) => row.lastSyncStatus ?? "—",
      },
      {
        id: "syncNew",
        header: "Newly processed",
        accessor: (row) => String(row.lastSyncProcessed ?? 0),
      },
      {
        id: "syncError",
        header: "Sync error",
        accessor: (row) => row.lastSyncError ?? "",
        cell: (row) => row.lastSyncError ?? "—",
      },
  ];

  return (
    <div className="flex flex-col gap-6 p-4 lg:p-6">
      <GymDataTable
        title="Devices"
        description="Register and monitor biometric devices by branch."
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        loading={loading}
        searchPlaceholder="Search name or serial"
        searchQuery={search}
        onSearchQueryChange={setSearch}
        addLabel="Register device"
        onAdd={openCreate}
        canView
        canEdit
        canToggleStatus
        canDelete
        onView={(row) => router.push(`/dashboard/biometric/devices/${row.id}`)}
        onEdit={openEdit}
        onToggleStatus={(row) => void toggle(row)}
        onDelete={(row) => void remove(row)}
        serverPagination={{
          total,
          pageIndex,
          pageSize,
          onPageIndexChange: setPageIndex,
          onPageSizeChange: setPageSize,
        }}
        tableMinWidth="96rem"
        emptyMessage="No devices found."
        footerStats={
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Total Devices", stats?.total],
              ["Online Devices", stats?.online],
              ["Offline Devices", stats?.offline],
              ["Inactive Devices", stats?.inactive],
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
              value={branchId}
              onChange={setBranchId}
              allLabel="All branches"
              options={branches.map((branch) => ({
                value: branch.id,
                label: branch.branchName,
              }))}
            />
            <FilterSelect
              value={status}
              onChange={setStatus}
              allLabel="All statuses"
              options={[
                { value: "ACTIVE", label: "Active" },
                { value: "INACTIVE", label: "Inactive" },
              ]}
            />
            <FilterSelect
              value={connectionStatus}
              onChange={setConnectionStatus}
              allLabel="All connections"
              options={[
                { value: "ONLINE", label: "Online" },
                { value: "OFFLINE", label: "Offline" },
                { value: "UNKNOWN", label: "Unknown" },
              ]}
            />
          </>
        }
      />

      <GymFormDialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? "Edit device" : "Register device"}
        description={
          editing
            ? "Changing IP, port, mode, or branch closes the current session for that address. Existing attendance history is kept."
            : "Registration does not enroll fingerprints or create attendance."
        }
        footer={
          <Button disabled={saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save"}
          </Button>
        }
      >
        <div className="grid gap-3">
          <Field label="Device name" error={errors.name}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Serial number" error={errors.serialNumber}>
            <Input value={form.serialNumber} onChange={(e) => setForm({ ...form, serialNumber: e.target.value })} />
          </Field>
          <Field label="Device model" error={errors.deviceModel}>
            <Input value={form.deviceModel} onChange={(e) => setForm({ ...form, deviceModel: e.target.value })} />
          </Field>
          <Field label="Branch" error={errors.branchId}>
            <Select value={form.branchId} onValueChange={(value) => setForm({ ...form, branchId: value ?? "" })}>
              <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
              <SelectContent>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={branch.id}>{branch.branchName}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Connection mode" error={errors.connectionMode}>
            <Select
              value={form.connectionMode}
              onValueChange={(value) =>
                setForm({ ...form, connectionMode: (value as DeviceConnectionMode) ?? "TCP" })
              }
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TCP">TCP</SelectItem>
                <SelectItem value="ADMS">ADMS</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {form.connectionMode === "ADMS" ? (
            <p className="text-sm text-amber-700">
              ADMS is stored as configuration only. Live TCP tests through node-zklib are not used for ADMS devices.
            </p>
          ) : (
            <>
              <Field label="IP address" error={errors.ipAddress}>
                <Input value={form.ipAddress} onChange={(e) => setForm({ ...form, ipAddress: e.target.value })} />
              </Field>
              <Field label="Port" error={errors.port}>
                <Input value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} />
              </Field>
            </>
          )}
        </div>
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
      <SelectTrigger
        className="h-9 min-w-[8.5rem] max-w-[11rem] rounded-lg bg-background text-xs"
        aria-label={allLabel}
      >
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
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1">
      <Label>{label}</Label>
      {children}
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
