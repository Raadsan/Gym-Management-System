"use client";

import * as React from "react";
import { toast } from "sonner";

import type { EnrollmentState } from "@/api/biometric/enrollmentApi";
import {
  trainerBiometricApi,
  type TrainerAvailableDevice,
} from "@/api/biometric/trainerBiometricApi";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ACTIVE: EnrollmentState[] = ["connecting", "waiting_for_finger", "processing"];

export function TrainerFingerprintEnrollPanel({
  trainerId,
  trainerName,
  trainerCode,
  onStateChange,
}: {
  trainerId: string;
  trainerName: string;
  trainerCode?: string | null;
  onStateChange?: (state: EnrollmentState | "idle") => void;
}) {
  const [enrolled, setEnrolled] = React.useState<boolean | null>(null);
  const [devices, setDevices] = React.useState<TrainerAvailableDevice[]>([]);
  const [deviceId, setDeviceId] = React.useState("");
  const [devicesError, setDevicesError] = React.useState<string | null>(null);
  const [state, setState] = React.useState<EnrollmentState | "idle">("idle");
  const [message, setMessage] = React.useState("Not enrolled");
  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const told = React.useRef<string | null>(null);
  const sessionRef = React.useRef<string | null>(null);
  const runningRef = React.useRef(false);
  const running = ACTIVE.includes(state as EnrollmentState);
  sessionRef.current = sessionId;
  runningRef.current = running;

  const onStateChangeRef = React.useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  React.useEffect(() => {
    onStateChangeRef.current?.(state);
  }, [state]);

  React.useEffect(() => {
    return () => {
      if (sessionRef.current && runningRef.current) {
        void trainerBiometricApi.cancelEnrollment(sessionRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    let ignore = false;
    setEnrolled(false);
    setMessage("Not enrolled");
    setState("idle");
    setSessionId(null);
    told.current = null;

    Promise.all([
      trainerBiometricApi.availableDevices({ trainerId }),
      trainerBiometricApi.trainerStatus(trainerId).catch(() => null),
    ])
      .then(([rows, status]) => {
        if (ignore) return;
        setDevices(rows);
        setDevicesError(
          rows.length === 0 ? "No active fingerprint device is available" : null
        );
        if (rows.length === 1) setDeviceId(rows[0].id);
        if (status?.enrolled) {
          setEnrolled(true);
          setState("completed");
          setMessage("Fingerprint Enrolled Successfully");
        }
      })
      .catch((error) => {
        if (ignore) return;
        setDevices([]);
        setDevicesError(
          error instanceof Error ? error.message : "Could not load devices"
        );
      });

    return () => {
      ignore = true;
    };
  }, [trainerId]);

  React.useEffect(() => {
    if (!sessionId || !running) return;
    const timer = window.setInterval(() => {
      trainerBiometricApi
        .enrollmentStatus(sessionId)
        .then((row) => {
          setState(row.state);
          setMessage(row.message);
          if (row.state === "completed" && told.current !== row.sessionId) {
            told.current = row.sessionId;
            setEnrolled(true);
            toast.success("Fingerprint Enrolled Successfully");
          }
          if (row.state === "failed" && told.current !== row.sessionId) {
            told.current = row.sessionId;
            toast.error(row.error || row.message);
          }
        })
        .catch((error) => {
          setState("failed");
          setMessage(
            error instanceof Error ? error.message : "Enrollment status failed"
          );
        });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionId, running]);

  const selectedDevice = devices.find((device) => device.id === deviceId) ?? null;

  async function start() {
    if (!deviceId) {
      toast.error("Select a biometric device");
      return;
    }
    setState("connecting");
    setMessage("Connecting to the fingerprint device");
    try {
      const session = await trainerBiometricApi.startEnrollment(trainerId, deviceId);
      setSessionId(session.sessionId);
      setState(session.state);
      setMessage(session.message);
    } catch (error) {
      setState("failed");
      const text = error instanceof Error ? error.message : "Enrollment failed";
      setMessage(text);
      toast.error(text);
    }
  }

  async function cancel() {
    if (!sessionId) return;
    const session = await trainerBiometricApi.cancelEnrollment(sessionId);
    setState(session.state);
    setMessage(session.message);
  }

  return (
    <section className="rounded-lg border p-4">
      <h3 className="text-sm font-semibold">Fingerprint enrollment</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {trainerName}
        {trainerCode ? ` · ${trainerCode}` : ""}
        {selectedDevice ? ` · ${selectedDevice.name}` : ""}
      </p>

      {devices.length > 1 ? (
        <div className="mt-3 space-y-1.5">
          <Label>Biometric device</Label>
          <Select
            value={deviceId}
            onValueChange={setDeviceId}
            disabled={running || enrolled === true}
          >
            <SelectTrigger className="h-10 w-full">
              <SelectValue placeholder="Select device" />
            </SelectTrigger>
            <SelectContent>
              {devices.map((device) => (
                <SelectItem key={device.id} value={device.id}>
                  {device.name}
                  {device.branch?.branchName ? ` · ${device.branch.branchName}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {devicesError ? (
        <p className="mt-3 text-sm text-destructive">{devicesError}</p>
      ) : null}

      <p className="mt-3 text-sm font-medium">{message}</p>
      {running ? (
        <p className="mt-2 text-sm text-muted-foreground">Enrollment in progress…</p>
      ) : null}

      <div className="mt-4 flex gap-2">
        {enrolled ? null : (
          <Button
            type="button"
            disabled={running || enrolled === null || !deviceId || Boolean(devicesError)}
            onClick={() => void start()}
          >
            Enroll Fingerprint
          </Button>
        )}
        {running ? (
          <Button type="button" variant="outline" onClick={() => void cancel()}>
            Cancel
          </Button>
        ) : null}
        {state === "failed" ? (
          <Button type="button" variant="outline" onClick={() => void start()}>
            Try again
          </Button>
        ) : null}
      </div>
    </section>
  );
}
