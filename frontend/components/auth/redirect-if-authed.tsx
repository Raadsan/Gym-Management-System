"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";
import { getSessionUser, saveSession } from "@/lib/auth-session";

/**
 * If already signed in, redirect to dashboard.
 * Always render children immediately so login is never stuck on "Loading…".
 */
export function RedirectIfAuthed({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  React.useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const session = await authClient.getSession();
        if (cancelled) return;
        const user = session.data?.user;
        if (!(user?.id && user.roleId)) return;

        const local = getSessionUser();
        if (!local || local.id !== user.id) {
          saveSession({
            id: user.id,
            fullName: user.name,
            email: user.email,
            roleId: user.roleId,
            roleName: local?.roleName ?? "",
          });
        }
        router.replace("/dashboard");
      } catch {
        // Ignore — stay on login.
      }
    }

    void check();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return <>{children}</>;
}
