"use client";

import * as React from "react";
import { toast } from "sonner";

import { staffBiometricApi } from "@/api";
import type { EnrollmentState } from "@/api/biometric/enrollmentApi";
import type {
  EligibleStaffUser,
  StaffAvailableDevice,
  StaffBiometricRegistration,
  StaffBiometricStats,
} from "@/api/biometric/staffBiometricApi";
import {
  GymDataTable,
  type GymDataTableColumn,
} from "@/components/gym/gym-data-table";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { RecordStatusBadge } from "@/components/gym-setup/record-status-badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateOnly } from "@/lib/format-date";

const ACTIVE_STATES: EnrollmentState[] = [
  "connecting",
  "waiting_for_finger",
  "processing",
];

function FilterSelect({
  value,
  onChange,
  allLabel,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
  options: { value: string; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-10 w-[180px]">
        <SelectValue />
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

export function StaffBiometricPage() {
  const [rows, setRows] = React.useState<StaffBiometricRegistration[]>([]);
  const [stats, setStats] = React.useState<StaffBiometricStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [total, setTotal] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");
  const [deviceFilter, setDeviceFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [filterDevices, setFilterDevices] = React.useState<StaffAvailableDevice[]>([]);

  const [viewOpen, setViewOpen] = React.useState(false);
  const [active, setActive] = React.useState<StaffBiometricRegistration | null>(null);

  const [enrollOpen, setEnrollOpen] = React.useState(false);
  const [staffOptions, setStaffOptions] = React.useState<EligibleStaffUser[]>([]);
  const [enrollDevices, setEnrollDevices] = React.useState<StaffAvailableDevice[]>([]);
  const [userId, setUserId] = React.useState("");
  const [deviceId, setDeviceId] = React.useState("");
  const [enrollState, setEnrollState] = React.useState<EnrollmentState | "idle">("idle");
  const [enrollMessage, setEnrollMessage] = React.useState("");
  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const told = React.useRef<string | null>(null);
  const sessionRef = React.useRef<string | null>(null);
  const runningRef = React.useRef(false);
  const enrollRunning = ACTIVE_STATES.includes(enrollState as EnrollmentState);
  sessionRef.current = sessionId;
  runningRef.current = enrollRunning;

  React.useEffect(() => {
    const timer = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [searchDebounced, deviceFilter, statusFilter, pageSize]);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = {
        page: pageIndex + 1,
        pageSize,
      };
      if (searchDebounced) params.search = searchDebounced;
      if (deviceFilter !== "ALL") params.deviceId = deviceFilter;
      if (statusFilter !== "ALL") params.status = statusFilter;
      const [list, summary] = await Promise.all([
        staffBiometricApi.list(params),
        staffBiometricApi.stats(),
      ]);
      setRows(list.items);
      setTotal(list.meta.total);
      setStats(summary);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load staff biometrics");
    } finally {
      setLoading(false);
    }
  }, [pageIndex, pageSize, searchDebounced, deviceFilter, statusFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    void staffBiometricApi.availableDevices().then(setFilterDevices).catch(() => {});
  }, []);

  React.useEffect(() => {
    return () => {
      if (sessionRef.current && runningRef.current) {
        void staffBiometricApi.cancelEnrollment(sessionRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (!sessionId || !enrollRunning) return;
    const timer = window.setInterval(() => {
      staffBiometricApi
        .enrollmentStatus(sessionId)
        .then((row) => {
          setEnrollState(row.state);
          setEnrollMessage(row.message);
          if (row.state === "completed" && told.current !== row.sessionId) {
            told.current = row.sessionId;
            toast.success("Staff fingerprint enrolled successfully");
            void load();
          }
          if (row.state === "failed" && told.current !== row.sessionId) {
            told.current = row.sessionId;
            toast.error(row.error || row.message);
          }
        })
        .catch((error) => {
          setEnrollState("failed");
          setEnrollMessage(
            error instanceof Error ? error.message : "Enrollment status failed"
          );
        });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionId, enrollRunning, load]);

  async function openEnroll() {
    setUserId("");
    setDeviceId("");
    setEnrollState("idle");
    setEnrollMessage("");
    setSessionId(null);
    told.current = null;
    setEnrollOpen(true);
    try {
      const [staff, devices] = await Promise.all([
        staffBiometricApi.availableStaff({ pageSize: 100 }),
        staffBiometricApi.availableDevices(),
      ]);
      setStaffOptions(staff.items);
      setEnrollDevices(devices);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load enrollment options");
    }
  }

  React.useEffect(() => {
    if (!enrollOpen || !deviceId) return;
    void staffBiometricApi
      .availableStaff({ deviceId, pageSize: 100 })
      .then((result) => setStaffOptions(result.items))
      .catch(() => {});
  }, [enrollOpen, deviceId]);

  async function startEnroll() {
    if (!userId || !deviceId) {
      toast.error("Select a staff user and a biometric device");
      return;
    }
    setEnrollState("connecting");
    setEnrollMessage("Connecting to the fingerprint device");
    try {
      const session = await staffBiometricApi.startEnrollment(userId, deviceId);
      setSessionId(session.sessionId);
      setEnrollState(session.state);
      setEnrollMessage(session.message);
    } catch (error) {
      setEnrollState("failed");
      const text = error instanceof Error ? error.message : "Enrollment failed";
      setEnrollMessage(text);
      toast.error(text);
    }
  }

  async function cancelEnroll() {
    if (!sessionId) return;
    const session = await staffBiometricApi.cancelEnrollment(sessionId);
    setEnrollState(session.state);
    setEnrollMessage(session.message);
  }

  async function toggle(row: StaffBiometricRegistration) {
    const next = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await staffBiometricApi.updateStatus(row.id, next);
      toast.success(
        next === "ACTIVE" ? "Staff biometric reactivated" : "Staff biometric deactivated"
      );
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Status update failed");
    }
  }

  const tight = "whitespace-nowrap px-3";
  const columns: GymDataTableColumn<StaffBiometricRegistration>[] = [
    {
      id: "name",
      header: "Staff",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => row.user.fullName,
    },
    {
      id: "login",
      header: "Email / username",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => `${row.user.email} ${row.user.username ?? ""}`,
      cell: (row) => (
        <span>
          {row.user.email}
          {row.user.username ? (
            <span className="text-muted-foreground"> · @{row.user.username}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "role",
      header: "Role",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => row.user.role.name,
    },
    {
      id: "device",
      header: "Device",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => row.device.name,
    },
    {
      id: "deviceUser",
      header: "Device user ID",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => row.deviceUserId,
    },
    {
      id: "enrolled",
      header: "Enrolled",
      headerClassName: tight,
      cellClassName: tight,
      accessor: (row) => row.createdAt,
      cell: (row) => formatDateOnly(row.createdAt),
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
        title="Staff Biometric"
        description="Register system user fingerprints for later entry authorization. Separate from member attendance enrollment."
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        loading={loading}
        searchPlaceholder="Search name, email, or username"
        searchQuery={search}
        onSearchQueryChange={setSearch}
        canView
        canToggleStatus
        onView={(row) => {
          setActive(row);
          setViewOpen(true);
        }}
        onToggleStatus={(row) => void toggle(row)}
        onAdd={() => void openEnroll()}
        addLabel="Enroll Staff Fingerprint"
        serverPagination={{
          total,
          pageIndex,
          pageSize,
          onPageIndexChange: setPageIndex,
          onPageSizeChange: setPageSize,
        }}
        emptyMessage="No staff biometric registrations yet."
        tableMinWidth="72rem"
        footerStats={
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Total Registrations", stats?.total],
              ["Active Registrations", stats?.active],
              ["Inactive Registrations", stats?.inactive],
              ["Registered Staff", stats?.registeredUsers],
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
              value={deviceFilter}
              onChange={setDeviceFilter}
              allLabel="All devices"
              options={filterDevices.map((device) => ({
                value: device.id,
                label: device.name,
              }))}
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
        open={viewOpen}
        onOpenChange={setViewOpen}
        title="Staff biometric details"
        description="Registration mapping for a system user fingerprint."
        footer={
          <Button type="button" variant="outline" onClick={() => setViewOpen(false)}>
            Close
          </Button>
        }
      >
        {active ? (
          <div className="grid gap-2 text-sm">
            <p>
              <strong>Staff:</strong> {active.user.fullName}
            </p>
            <p>
              <strong>Email:</strong> {active.user.email}
            </p>
            <p>
              <strong>Username:</strong> {active.user.username || "—"}
            </p>
            <p>
              <strong>Role:</strong> {active.user.role.name}
            </p>
            <p>
              <strong>User status:</strong> {active.user.status}
            </p>
            <p>
              <strong>Device:</strong> {active.device.name} · {active.device.serialNumber}
            </p>
            <p>
              <strong>Branch:</strong> {active.device.branch?.branchName || "—"}
            </p>
            <p>
              <strong>Device user ID:</strong> {active.deviceUserId}
            </p>
            <p>
              <strong>Biometric status:</strong> {active.status}
            </p>
            <p>
              <strong>Enrolled:</strong> {formatDateOnly(active.createdAt)}
            </p>
          </div>
        ) : null}
      </GymFormDialog>

      <GymFormDialog
        open={enrollOpen}
        onOpenChange={(open) => {
          if (enrollRunning) return;
          setEnrollOpen(open);
        }}
        size="lg"
        title="Enroll staff fingerprint"
        description="Select an active system user and device. The staff member must place their finger on the K40 Pro scanner."
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            {enrollRunning ? (
              <Button type="button" variant="outline" onClick={() => void cancelEnroll()}>
                Cancel enrollment
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => setEnrollOpen(false)}>
                Close
              </Button>
            )}
            {enrollState === "completed" ? null : (
              <Button
                type="button"
                disabled={enrollRunning || !userId || !deviceId}
                onClick={() => void startEnroll()}
              >
                {enrollState === "failed" ? "Try again" : "Start enrollment"}
              </Button>
            )}
          </div>
        }
      >
        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label>Biometric device</Label>
            <Select value={deviceId} onValueChange={setDeviceId} disabled={enrollRunning}>
              <SelectTrigger className="h-10 w-full">
                <SelectValue placeholder="Select device" />
              </SelectTrigger>
              <SelectContent>
                {enrollDevices.map((device) => (
                  <SelectItem key={device.id} value={device.id}>
                    {device.name}
                    {device.branch?.branchName ? ` · ${device.branch.branchName}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Staff user</Label>
            <Select value={userId} onValueChange={setUserId} disabled={enrollRunning}>
              <SelectTrigger className="h-10 w-full">
                <SelectValue placeholder="Select system user" />
              </SelectTrigger>
              <SelectContent>
                {staffOptions.map((user) => (
                  <SelectItem key={user.id} value={user.id}>
                    {user.fullName} · {user.role.name}
                    {user.username ? ` · @${user.username}` : ` · ${user.email}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {enrollMessage ? (
            <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">{enrollMessage}</p>
          ) : null}
          {enrollState === "waiting_for_finger" ? (
            <p className="text-sm font-medium">
              Please place your thumb on the ZKTeco fingerprint scanner.
            </p>
          ) : null}
        </div>
      </GymFormDialog>
    </div>
  );
}
