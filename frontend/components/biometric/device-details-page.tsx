"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";

import { biometricDeviceApi } from "@/api";
import type {
  BiometricDevice,
  DeviceLiveInfo,
  DeviceLiveStatus,
} from "@/api/biometric/biometricDeviceApi";
import { RecordStatusBadge } from "@/components/gym-setup/record-status-badge";
import { Button } from "@/components/ui/button";

export function DeviceDetailsPage({ deviceId }: { deviceId: string }) {
  const [device, setDevice] = React.useState<BiometricDevice | null>(null);
  const [live, setLive] = React.useState<DeviceLiveStatus | null>(null);
  const [info, setInfo] = React.useState<DeviceLiveInfo | null>(null);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      setDevice(await biometricDeviceApi.get(deviceId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load device");
    } finally {
      setLoading(false);
    }
  }, [deviceId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void biometricDeviceApi.get(deviceId).then(setDevice).catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [deviceId]);

  async function refreshStatus() {
    try {
      const status = await biometricDeviceApi.status(deviceId);
      setLive(status);
      toast.success(status.isOnline ? "Device is online" : "Device is not online");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Status check failed");
    }
  }

  async function loadInfo() {
    try {
      const next = await biometricDeviceApi.info(deviceId);
      setInfo(next);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Device info failed");
    }
  }

  async function test() {
    try {
      const result = await biometricDeviceApi.testConnection(deviceId);
      toast.success(`Connected · ${result.userCounts ?? 0} users`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Connection test failed");
    }
  }

  async function toggle() {
    if (!device) return;
    const next = device.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await biometricDeviceApi.updateStatus(device.id, next);
      toast.success("Status updated");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Status update failed");
    }
  }

  if (loading && !device) return <p className="p-6 text-sm">Loading device…</p>;
  if (!device) return <p className="p-6 text-sm">Device not found.</p>;

  return (
    <div className="flex flex-col gap-6 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard/biometric/devices" className="text-sm text-muted-foreground">
            Back to devices
          </Link>
          <h2 className="text-2xl font-semibold">{device.name}</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void test()}>Test connection</Button>
          <Button variant="outline" onClick={() => void refreshStatus()}>Refresh status</Button>
          <Button variant="outline" onClick={() => void loadInfo()}>Device information</Button>
          <Button variant="outline" onClick={() => void toggle()}>
            {device.status === "ACTIVE" ? "Deactivate" : "Activate"}
          </Button>
        </div>
      </div>

      <section className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-2">
        <Info label="Serial number" value={device.serialNumber} />
        <Info label="Model" value={device.deviceModel} />
        <Info label="Branch" value={device.branch?.branchName ?? "—"} />
        <Info label="IP address" value={device.ipAddress ?? "—"} />
        <Info label="Port" value={String(device.port)} />
        <Info label="Connection mode" value={device.connectionMode} />
        <div>
          <p className="text-xs text-muted-foreground">Status</p>
          <RecordStatusBadge status={device.status} />
        </div>
      </section>

      <section className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-2">
        <Info label="Stored connection" value={device.connectionStatus} />
        <Info label="Live status" value={live?.connectionStatus ?? "Not checked"} />
        <Info label="Last seen" value={device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : "—"} />
        <Info label="Last checked" value={live?.checkedAt ? new Date(live.checkedAt).toLocaleString() : "—"} />
        <Info label="Connection type" value={info?.connectionType ?? "—"} />
        <Info label="Last error" value={live?.lastError ?? "—"} />
      </section>

      <section className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-2">
        <Info label="Last synchronization" value={stamp(device.lastSyncAt)} />
        <Info label="Last successful synchronization" value={stamp(device.lastSuccessfulSyncAt)} />
        <Info label="Synchronization result" value={device.lastSyncStatus ?? "—"} />
        <Info label="Retrieved records" value={String(device.lastSyncRetrieved ?? 0)} />
        <Info label="Newly processed records" value={String(device.lastSyncProcessed ?? 0)} />
        <Info label="Duplicate records" value={String(device.lastSyncDuplicates ?? 0)} />
        <Info label="Allowed" value={String(device.lastSyncAllowed ?? 0)} />
        <Info label="Denied" value={String(device.lastSyncDenied ?? 0)} />
        <Info label="Synchronization error" value={device.lastSyncError ?? "—"} />
      </section>

      <section className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-3">
        <Info label="Registered users" value={String(info?.userCounts ?? live?.info?.userCounts ?? "—")} />
        <Info label="Attendance logs" value={String(info?.logCounts ?? live?.info?.logCounts ?? "—")} />
        <Info label="Log capacity" value={String(info?.logCapacity ?? live?.info?.logCapacity ?? "—")} />
      </section>
    </div>
  );
}

function stamp(value: string | null | undefined) {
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

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}
