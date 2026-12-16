"use client";

import * as React from "react";
import { toast } from "sonner";

import { attendanceApi, branchApi, memberApi } from "@/api";
import type { Branch } from "@/api/types";
import type { SyncDeviceStatus } from "@/api/biometric/attendanceApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type ReportKind = "daily" | "weekly" | "monthly";

const REASONS = [
  ["BIOMETRIC_NOT_REGISTERED", "Biometric not registered"],
  ["BIOMETRIC_INACTIVE", "Biometric registration inactive"],
  ["DEVICE_INACTIVE", "Device inactive"],
  ["MEMBERSHIP_EXPIRED", "Membership expired"],
  ["MEMBERSHIP_NOT_STARTED", "Membership not started"],
  ["MEMBERSHIP_SUSPENDED", "Membership suspended"],
  ["MEMBERSHIP_CANCELLED", "Membership cancelled"],
  ["MEMBERSHIP_NOT_FOUND", "No active membership found"],
  ["PAYMENT_INCOMPLETE", "Membership payment incomplete"],
  ["MEMBER_BRANCH_MISMATCH", "Member belongs to a different branch"],
];

function stamp(value: string) {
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

export function AttendanceReportsPage() {
  const [kind, setKind] = React.useState<ReportKind>("daily");
  const [date, setDate] = React.useState("");
  const [year, setYear] = React.useState("");
  const [month, setMonth] = React.useState("");
  const [branchId, setBranchId] = React.useState("ALL");
  const [deviceId, setDeviceId] = React.useState("ALL");
  const [memberId, setMemberId] = React.useState("ALL");
  const [decision, setDecision] = React.useState("ALL");
  const [reason, setReason] = React.useState("ALL");
  const [branches, setBranches] = React.useState<Branch[]>([]);
  const [devices, setDevices] = React.useState<SyncDeviceStatus[]>([]);
  const [members, setMembers] = React.useState<{ id: string; label: string }[]>([]);
  const [report, setReport] = React.useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    void branchApi.list({ status: "ACTIVE", pageSize: 100 }).then((res) => setBranches(res.items)).catch(() => {});
    void attendanceApi.syncStatus().then(setDevices).catch(() => {});
    void memberApi.list().then((members) => {
      setMembers(members.map((member) => ({ id: member.id, label: `${member.memberCode} · ${member.fullName}` })));
    }).catch(() => {});
  }, []);

  function filters() {
    return {
      branchId: branchId === "ALL" ? undefined : branchId,
      deviceId: deviceId === "ALL" ? undefined : deviceId,
      memberId: memberId === "ALL" ? undefined : memberId,
      decision: decision === "ALL" ? undefined : decision,
      denialReason: reason === "ALL" ? undefined : reason,
    };
  }

  async function load() {
    setLoading(true);
    try {
      const common = filters();
      if (kind === "daily") setReport(await attendanceApi.dailyReport({ date, ...common }) as Record<string, unknown>);
      else if (kind === "weekly") setReport(await attendanceApi.weeklyReport({ date, ...common }) as Record<string, unknown>);
      else setReport(await attendanceApi.monthlyReport({ year, month, ...common }) as Record<string, unknown>);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load report");
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Mogadishu" }).format(new Date());
    setDate(today);
    setYear(today.slice(0, 4));
    setMonth(String(Number(today.slice(5, 7))));
  }, []);

  React.useEffect(() => {
    if (!date || (kind === "monthly" && !year)) return;
    void load();
    // Reload when the report type changes. Filter edits apply from Run report.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, date, year, month]);

  async function download() {
    const params = new URLSearchParams({ report: kind, ...Object.fromEntries(Object.entries({
      date: kind === "monthly" ? "" : date,
      year: kind === "monthly" ? year : "",
      month: kind === "monthly" ? month : "",
      ...filters(),
    }).filter((entry) => entry[1])) });
    const response = await fetch(`/api/biometric/attendance/reports/export?${params}`, { credentials: "include" });
    if (!response.ok) {
      toast.error("Export failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `attendance-${kind}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const rows = (report?.rows as { memberCode: string; fullName: string; branch: string; device: string; firstScanAt: string; membership: string | null; membershipStatus: string | null }[] | undefined) ?? [];

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-4 overflow-x-hidden p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Attendance reports</h2>
          <p className="text-sm text-muted-foreground">Dates use the Africa/Mogadishu calendar. Unique attendance is one record per member per day.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void download()}>Export CSV</Button>
          <Button onClick={() => void load()}>{loading ? "Loading…" : "Run report"}</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(["daily", "weekly", "monthly"] as ReportKind[]).map((item) => (
          <Button key={item} variant={kind === item ? "default" : "outline"} onClick={() => setKind(item)}>
            {item[0].toUpperCase() + item.slice(1)}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {kind === "monthly" ? (
          <>
            <Input value={year} onChange={(event) => setYear(event.target.value)} className="h-9 w-24" aria-label="Year" />
            <Input value={month} onChange={(event) => setMonth(event.target.value)} className="h-9 w-20" aria-label="Month" />
          </>
        ) : (
          <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="h-9 w-40" aria-label={kind === "weekly" ? "Week of" : "Date"} />
        )}
        <Choice value={branchId} onChange={setBranchId} allLabel="All branches" options={branches.map((branch) => ({ value: branch.id, label: branch.branchName }))} />
        <Choice value={deviceId} onChange={setDeviceId} allLabel="All devices" options={devices.map((device) => ({ value: device.id, label: device.name }))} />
        <Choice value={memberId} onChange={setMemberId} allLabel="All members" options={members.map((m) => ({ value: m.id, label: m.label }))} />
        <Choice value={decision} onChange={setDecision} allLabel="All decisions" options={[{ value: "ALLOWED", label: "ALLOWED" }, { value: "DENIED", label: "DENIED" }]} />
        <Choice value={reason} onChange={setReason} allLabel="All reasons" options={REASONS.map(([value, label]) => ({ value, label }))} />
      </div>

      {report ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Card label={kind === "monthly" ? "Unique attendance" : "Unique members"} value={String(report.uniqueAttendance ?? report.uniqueMembers ?? 0)} />
          <Card label="Allowed scans" value={String(report.allowedScans ?? 0)} />
          <Card label="Denied scans" value={String(report.deniedScans ?? 0)} />
          <Card label="Total scans" value={String(report.totalScans ?? 0)} />
        </div>
      ) : null}

      <RowsTable rows={rows} />

      {kind === "monthly" && report ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <GroupTable title="By branch" rows={(report.byBranch as Group[]) ?? []} />
          <GroupTable title="By device" rows={(report.byDevice as Group[]) ?? []} />
          <div className="overflow-x-auto rounded-xl border bg-white lg:col-span-2">
            <table className="w-full text-sm">
              <thead className="bg-sidebar text-left text-xs uppercase text-sidebar-foreground">
                <tr><th className="px-3 py-2">Member</th><th className="px-3 py-2">Days attended</th></tr>
              </thead>
              <tbody>
                {((report.frequentMembers as { memberCode: string; fullName: string; daysAttended: number }[]) ?? []).map((member) => (
                  <tr key={member.memberCode} className="border-t">
                    <td className="px-3 py-2">{member.memberCode} · {member.fullName}</td>
                    <td className="px-3 py-2">{member.daysAttended}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

type Group = { label: string; uniqueMembers: number; allowedScans: number; deniedScans: number };

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-white p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}

function RowsTable({ rows }: { rows: { memberCode: string; fullName: string; branch: string; device: string; firstScanAt: string; membership: string | null; membershipStatus: string | null }[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full min-w-[48rem] text-sm">
        <thead className="bg-sidebar text-left text-xs uppercase text-sidebar-foreground">
          <tr>
            {["Member code", "Member name", "Branch", "Device", "First attendance", "Membership"].map((header) => (
              <th key={header} className="whitespace-nowrap px-3 py-2">{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? <tr><td className="px-3 py-4 text-muted-foreground" colSpan={6}>No attendance for this selection.</td></tr> : rows.map((row) => (
            <tr key={`${row.memberCode}-${row.firstScanAt}`} className="border-t">
              <td className="px-3 py-2">{row.memberCode}</td>
              <td className="px-3 py-2">{row.fullName}</td>
              <td className="px-3 py-2">{row.branch}</td>
              <td className="px-3 py-2">{row.device}</td>
              <td className="whitespace-nowrap px-3 py-2">{stamp(row.firstScanAt)}</td>
              <td className="px-3 py-2">{row.membership ?? "—"} {row.membershipStatus ? `· ${row.membershipStatus}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GroupTable({ title, rows }: { title: string; rows: Group[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-white">
      <p className="px-3 py-2 text-sm font-medium">{title}</p>
      <table className="w-full text-sm">
        <thead className="bg-sidebar text-left text-xs uppercase text-sidebar-foreground">
          <tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Members</th><th className="px-3 py-2">Allowed</th><th className="px-3 py-2">Denied</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t">
              <td className="px-3 py-2">{row.label}</td>
              <td className="px-3 py-2">{row.uniqueMembers}</td>
              <td className="px-3 py-2">{row.allowedScans}</td>
              <td className="px-3 py-2">{row.deniedScans}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Choice({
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
    <Select value={value} onValueChange={(next) => onChange(next ?? "ALL")}>
      <SelectTrigger className="h-9 min-w-[8.5rem] max-w-[14rem]"><SelectValue placeholder={allLabel} /></SelectTrigger>
      <SelectContent>
        <SelectItem value="ALL">{allLabel}</SelectItem>
        {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
