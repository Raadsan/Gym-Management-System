"use client";

import * as React from "react";
import { toast } from "sonner";

import { attendanceApi, branchApi } from "@/api";
import type { Branch } from "@/api/types";
import type {
  AttendanceScan,
  AttendanceStats,
  DailyAttendance,
  SyncDeviceStatus,
  SyncSummary,
} from "@/api/biometric/attendanceApi";
import { GymDataTable, type GymDataTableColumn } from "@/components/gym/gym-data-table";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ZONE = "Africa/Mogadishu";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const REASON_LABELS: Record<string, string> = {
  BIOMETRIC_NOT_REGISTERED: "Biometric not registered",
  BIOMETRIC_INACTIVE: "Biometric registration inactive",
  DEVICE_INACTIVE: "Device inactive",
  MEMBER_NOT_FOUND: "Member not found",
  MEMBERSHIP_NOT_FOUND: "No active membership found",
  MEMBERSHIP_PENDING: "Membership pending",
  MEMBERSHIP_SUSPENDED: "Membership suspended",
  MEMBERSHIP_CANCELLED: "Membership cancelled",
  MEMBERSHIP_EXPIRED: "Membership expired",
  MEMBERSHIP_NOT_STARTED: "Membership not started",
  PAYMENT_INCOMPLETE: "Membership payment incomplete",
  AUTHORIZATION_DISABLED: "Biometric authorization disabled",
  MEMBER_BRANCH_MISMATCH: "Member belongs to a different branch",
};

function mogadishuStamp(value: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h12",
  }).formatToParts(new Date(value));
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = pick("hour").padStart(2, "0");
  const dayPeriod = pick("dayPeriod").toUpperCase();
  return `${pick("day")} ${pick("month")} ${pick("year")}, ${hour}:${pick("minute")} ${dayPeriod}`;
}

function calendarLabel(value: string) {
  const ymd = value.slice(0, 10);
  const [year, month, day] = ymd.split("-");
  if (!year || !month || !day) return value;
  return `${day} ${MONTHS[Number(month) - 1] ?? month} ${year}`;
}

function reasonLabel(reason: string | null) {
  if (!reason) return "—";
  return REASON_LABELS[reason] ?? reason.replaceAll("_", " ");
}

function attendanceLabel(decision: string, created: boolean) {
  if (decision !== "ALLOWED") return "Not Created";
  return created ? "Created" : "Already Recorded";
}

export function AttendancePage() {
  const [tab, setTab] = React.useState<"scans" | "daily">("daily");
  const [stats, setStats] = React.useState<AttendanceStats | null>(null);
  const [branches, setBranches] = React.useState<Branch[]>([]);
  const [devices, setDevices] = React.useState<SyncDeviceStatus[]>([]);
  const [scans, setScans] = React.useState<AttendanceScan[]>([]);
  const [daily, setDaily] = React.useState<DailyAttendance[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [search, setSearch] = React.useState("");
  const [searchDebounced, setSearchDebounced] = React.useState("");
  const [branchId, setBranchId] = React.useState("ALL");
  const [deviceId, setDeviceId] = React.useState("ALL");
  const [decision, setDecision] = React.useState("ALL");
  const [reason, setReason] = React.useState("ALL");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [dailyDate, setDailyDate] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState<AttendanceScan | null>(null);
  const [syncOpen, setSyncOpen] = React.useState(false);
  const [syncDeviceId, setSyncDeviceId] = React.useState("");
  const [syncing, setSyncing] = React.useState(false);
  const [summary, setSummary] = React.useState<SyncSummary | null>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setSearchDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  React.useEffect(() => {
    setPageIndex(0);
  }, [searchDebounced, branchId, deviceId, decision, reason, dateFrom, dateTo, dailyDate, pageSize, tab]);

  const refreshInFlight = React.useRef(false);

  const load = React.useCallback(async (silent = false) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    if (!silent) setLoading(true);
    try {
      const branch = branchId === "ALL" ? undefined : branchId;
      const statsPromise = attendanceApi.statistics(branch);
      if (tab === "scans") {
        const [list, summaryStats] = await Promise.all([
          attendanceApi.list({
            page: pageIndex + 1,
            pageSize,
            search: searchDebounced || undefined,
            branchId: branch,
            deviceId: deviceId === "ALL" ? undefined : deviceId,
            decision: decision === "ALL" ? undefined : decision,
            denialReason: reason === "ALL" ? undefined : reason,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined,
          }),
          statsPromise,
        ]);
        setScans(list.items);
        setTotal(list.meta.total);
        setStats(summaryStats);
        void attendanceApi.syncStatus().then(setDevices).catch(() => {});
      } else {
        const [list, summaryStats] = await Promise.all([
          attendanceApi.daily({
            page: pageIndex + 1,
            pageSize,
            search: searchDebounced || undefined,
            branchId: branch,
            date: dailyDate || undefined,
          }),
          statsPromise,
        ]);
        setDaily(list.items);
        setTotal(list.meta.total);
        setStats(summaryStats);
        void attendanceApi.syncStatus().then(setDevices).catch(() => {});
      }
    } catch (error) {
      if (!silent) {
        toast.error(error instanceof Error ? error.message : "Failed to load attendance");
      }
    } finally {
      refreshInFlight.current = false;
      if (!silent) setLoading(false);
    }
  }, [tab, pageIndex, pageSize, searchDebounced, branchId, deviceId, decision, reason, dateFrom, dateTo, dailyDate]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void load(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [load]);

  React.useEffect(() => {
    void branchApi.list({ status: "ACTIVE", pageSize: 100 }).then((res) => setBranches(res.items)).catch(() => {});
    void attendanceApi.syncStatus().then(setDevices).catch(() => {});
  }, []);

  async function openDetails(row: AttendanceScan) {
    try {
      setActive(await attendanceApi.get(row.id));
      setOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load details");
    }
  }

  async function runSync() {
    if (!syncDeviceId || syncing) return;
    setSyncing(true);
    try {
      const result = await attendanceApi.sync(syncDeviceId);
      setSummary(result);
      toast.success("Device logs synchronized");
      await load();
      setDevices(await attendanceApi.syncStatus());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  const scanColumns: GymDataTableColumn<AttendanceScan>[] = [
    col("code", "Member code", "w-[7.5rem]", (row) => row.member?.memberCode ?? "—"),
    col("name", "Member name", "w-[9rem]", (row) => row.member?.fullName ?? "Unidentified"),
    col("phone", "Phone", "w-[8rem]", (row) => row.member?.phone ?? "—"),
    col("branch", "Branch", "w-[8rem]", (row) => row.device.branch?.branchName ?? "—"),
    col("device", "Device", "w-[11rem]", (row) => row.device.name),
    col("time", "Scan time", "w-[13.5rem]", (row) => mogadishuStamp(row.scannedAt), (row) => mogadishuStamp(row.scannedAt)),
    {
      id: "decision",
      header: "Decision",
      headerClassName: cellWidth("w-[6.5rem]"),
      cellClassName: cellWidth("w-[6.5rem]"),
      accessor: (row) => row.decision,
      cell: (row) => (
        <span className={row.decision === "ALLOWED" ? "font-medium text-emerald-700" : "font-medium text-red-700"}>
          {row.decision}
        </span>
      ),
    },
    {
      id: "created",
      header: "Attendance",
      headerClassName: cellWidth("w-[10.5rem]"),
      cellClassName: cellWidth("w-[10.5rem]"),
      accessor: (row) => attendanceLabel(row.decision, row.attendanceCreated),
      cell: (row) => attendanceLabel(row.decision, row.attendanceCreated),
    },
  ];

  const dailyColumns: GymDataTableColumn<DailyAttendance>[] = [
    col("code", "Member code", "w-[7.5rem]", (row) => row.member.memberCode),
    col("name", "Member name", "w-[9rem]", (row) => row.member.fullName),
    col("phone", "Phone", "w-[8rem]", (row) => row.member.phone),
    col("branch", "Branch", "w-[8rem]", (row) => row.member.branch?.branchName ?? "—"),
    col("plan", "Membership", "w-[9rem]", (row) => row.membership?.plan?.name ?? row.membership?.status ?? "—"),
    col("scan", "First scan", "w-[13.5rem]", (row) => mogadishuStamp(row.firstScanAt), (row) => mogadishuStamp(row.firstScanAt)),
    col("date", "Attendance date", "w-[10rem]", (row) => calendarLabel(row.attendanceDate), (row) => calendarLabel(row.attendanceDate)),
    col("device", "Device", "w-[11rem]", (row) => row.device.name),
  ];

  const deviceLog = active?.rawPayload ? readDeviceLog(active.rawPayload) : null;

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-4 overflow-x-hidden p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button variant={tab === "scans" ? "default" : "outline"} onClick={() => setTab("scans")}>Scans</Button>
          <Button variant={tab === "daily" ? "default" : "outline"} onClick={() => setTab("daily")}>Daily attendance</Button>
        </div>
        <Button onClick={() => { setSummary(null); setSyncOpen(true); }}>Sync device logs</Button>
      </div>

      {tab === "scans" ? (
        <GymDataTable
          title="Attendance"
          description="Fingerprint scans are collected automatically. Times are Africa/Mogadishu."
          data={scans}
          columns={scanColumns}
          getRowId={(row) => row.id}
          loading={loading}
          searchQuery={search}
          onSearchQueryChange={setSearch}
          searchPlaceholder="Search name, code, or phone"
          canView
          onView={(row) => void openDetails(row)}
          tableMinWidth="88rem"
          serverPagination={{ total, pageIndex, pageSize, onPageIndexChange: setPageIndex, onPageSizeChange: setPageSize }}
          emptyMessage="No attendance scans yet."
          footerStats={<StatsCards stats={stats} />}
          toolbar={
            <>
              <FilterSelect value={branchId} onChange={setBranchId} allLabel="All branches" options={branches.map((branch) => ({ value: branch.id, label: branch.branchName }))} />
              <FilterSelect value={deviceId} onChange={setDeviceId} allLabel="All devices" options={devices.map((device) => ({ value: device.id, label: device.name }))} />
              <FilterSelect value={decision} onChange={setDecision} allLabel="All decisions" options={[{ value: "ALLOWED", label: "Allowed" }, { value: "DENIED", label: "Denied" }]} />
              <FilterSelect value={reason} onChange={setReason} allLabel="All reasons" options={REASONS.map((item) => ({ value: item, label: reasonLabel(item) }))} />
              <Input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="h-9 w-36" aria-label="From date" />
              <Input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="h-9 w-36" aria-label="To date" />
            </>
          }
        />
      ) : (
        <GymDataTable
          title="Daily attendance"
          description="One accepted attendance record per member per Mogadishu calendar day."
          data={daily}
          columns={dailyColumns}
          getRowId={(row) => row.id}
          loading={loading}
          searchQuery={search}
          onSearchQueryChange={setSearch}
          searchPlaceholder="Search name, code, or phone"
          tableMinWidth="80rem"
          serverPagination={{ total, pageIndex, pageSize, onPageIndexChange: setPageIndex, onPageSizeChange: setPageSize }}
          emptyMessage="No daily attendance for this date."
          footerStats={<StatsCards stats={stats} />}
          toolbar={
            <>
              <FilterSelect value={branchId} onChange={setBranchId} allLabel="All branches" options={branches.map((branch) => ({ value: branch.id, label: branch.branchName }))} />
              <Input type="date" value={dailyDate} onChange={(event) => setDailyDate(event.target.value)} className="h-9 w-40" aria-label="Attendance date" />
            </>
          }
        />
      )}

      <GymFormDialog open={open} onOpenChange={setOpen} title="Scan details" size="lg" footer={null}>
        {active ? (
          <div className="grid gap-2 text-sm">
            <p><strong>Member name:</strong> {active.member?.fullName ?? "Unidentified"}</p>
            <p><strong>Member code:</strong> {active.member?.memberCode ?? "—"}</p>
            <p><strong>Phone:</strong> {active.member?.phone ?? "—"}</p>
            <p><strong>Branch:</strong> {active.device.branch?.branchName ?? "—"}</p>
            <p><strong>Device name:</strong> {active.device.name}</p>
            <p><strong>Device user ID:</strong> {active.deviceUserId || "—"}</p>
            <p><strong>Scan date and time:</strong> {mogadishuStamp(active.scannedAt)}</p>
            <p><strong>Decision:</strong> {active.decision}</p>
            <p><strong>Denial reason:</strong> {reasonLabel(active.denialReason)}</p>
            <p><strong>Attendance status:</strong> {attendanceLabel(active.decision, active.attendanceCreated)}</p>
            {deviceLog ? (
              <div className="mt-2 grid gap-1">
                <p><strong>Raw device log</strong></p>
                <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">{deviceLog}</pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </GymFormDialog>

      <GymFormDialog
        open={syncOpen}
        onOpenChange={setSyncOpen}
        title="Sync device logs"
        description="Downloads the device log and processes punches that are not already stored."
        footer={<Button disabled={syncing || !syncDeviceId} onClick={() => void runSync()}>{syncing ? "Syncing…" : "Sync"}</Button>}
      >
        <Select value={syncDeviceId} onValueChange={(value) => setSyncDeviceId(value ?? "")}>
          <SelectTrigger>
            <SelectValue placeholder="Select device">
              {(selected) => {
                const device = devices.find((item) => item.id === selected);
                return device
                  ? `${device.name}${device.branch?.branchName ? ` · ${device.branch.branchName}` : ""}`
                  : "Select device";
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {devices.filter((device) => device.status === "ACTIVE").map((device) => (
              <SelectItem key={device.id} value={device.id}>
                {device.name} · {device.branch?.branchName} · {device.connectionStatus}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {summary ? (
          <div className="mt-3 grid gap-1 text-sm">
            <p>Retrieved: {summary.retrieved ?? 0}</p>
            <p>Newly processed: {summary.processed ?? 0}</p>
            <p>Duplicates: {summary.duplicates ?? 0}</p>
            <p>Allowed: {summary.allowed ?? 0}</p>
            <p>Denied: {summary.denied ?? 0}</p>
            <p>Errors: {summary.errors ?? 0}</p>
          </div>
        ) : null}
      </GymFormDialog>
    </div>
  );
}

const REASONS = [
  "BIOMETRIC_NOT_REGISTERED",
  "BIOMETRIC_INACTIVE",
  "DEVICE_INACTIVE",
  "MEMBER_NOT_FOUND",
  "MEMBERSHIP_NOT_FOUND",
  "MEMBERSHIP_PENDING",
  "MEMBERSHIP_SUSPENDED",
  "MEMBERSHIP_CANCELLED",
  "MEMBERSHIP_EXPIRED",
  "MEMBERSHIP_NOT_STARTED",
  "PAYMENT_INCOMPLETE",
  "MEMBER_BRANCH_MISMATCH",
  "AUTHORIZATION_DISABLED",
];

function StatsCards({ stats }: { stats: AttendanceStats | null }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ["Total scans today", stats?.totalScans],
        ["Allowed scans", stats?.allowedScans],
        ["Denied scans", stats?.deniedScans],
        ["Members attended", stats?.membersAttended],
      ].map(([label, value]) => (
        <div key={String(label)} className="rounded-xl border bg-white p-4">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold">{value ?? "—"}</p>
        </div>
      ))}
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

function cellWidth(width: string) {
  return `${width} overflow-hidden px-3 align-middle whitespace-nowrap`;
}

function col<T>(
  id: string,
  header: string,
  width: string,
  accessor: (row: T) => string,
  cell?: (row: T) => React.ReactNode
): GymDataTableColumn<T> {
  return {
    id,
    header,
    headerClassName: cellWidth(width),
    cellClassName: cellWidth(width),
    accessor,
    cell,
  };
}

function readDeviceLog(raw: string) {
  try {
    const parsed = JSON.parse(raw) as { source?: unknown };
    if (parsed.source) return JSON.stringify(parsed.source, null, 2);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return raw.trim() ? raw : null;
  }
}
