"use client";

import * as React from "react";
import { toast } from "sonner";

import { enrollmentApi, type EnrollmentState } from "@/api/biometric/enrollmentApi";
import { Button } from "@/components/ui/button";

const ACTIVE: EnrollmentState[] = ["connecting", "waiting_for_finger", "processing"];

export function FingerprintEnrollPanel({
  memberId,
  memberName,
  memberCode,
  onStateChange,
}: {
  memberId: string;
  memberName: string;
  memberCode?: string | null;
  onStateChange?: (state: EnrollmentState | "idle") => void;
}) {
  const [enrolled, setEnrolled] = React.useState<boolean | null>(null);
  const [deviceName, setDeviceName] = React.useState<string | null>(null);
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
        void enrollmentApi.cancel(sessionRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    let ignore = false;
    enrollmentApi
      .member(memberId)
      .then((row) => {
        if (ignore) return;
        setEnrolled(row.enrolled);
        setDeviceName(row.device?.name ?? null);
        if (row.enrolled) {
          setState("completed");
          setMessage("Fingerprint Enrolled Successfully");
        }
      })
      .catch(() => {
        if (!ignore) setEnrolled(false);
      });
    return () => {
      ignore = true;
    };
  }, [memberId]);

  React.useEffect(() => {
    if (!sessionId || !running) return;
    const timer = window.setInterval(() => {
      enrollmentApi
        .status(sessionId)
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
          setMessage(error instanceof Error ? error.message : "Enrollment status failed");
        });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionId, running]);

  async function start() {
    setState("connecting");
    setMessage("Connecting to the fingerprint device");
    try {
      const session = await enrollmentApi.start(memberId);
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
    const session = await enrollmentApi.cancel(sessionId);
    setState(session.state);
    setMessage(session.message);
  }

  return (
    <section className="rounded-lg border p-4">
      <h3 className="text-sm font-semibold">Fingerprint enrollment</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {memberName}
        {memberCode ? ` · ${memberCode}` : ""}
        {deviceName ? ` · ${deviceName}` : ""}
      </p>
      <p className="mt-3 text-sm font-medium">{message}</p>
      {running ? <p className="mt-2 text-sm text-muted-foreground">Enrollment in progress…</p> : null}
      <div className="mt-4 flex gap-2">
        {enrolled ? null : (
          <Button type="button" disabled={running || enrolled === null} onClick={() => void start()}>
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
