"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";
import { clearSession, getSessionUser, saveSession } from "@/lib/auth-session";

/**
 * Client session guard. Renders nothing so the dashboard layout can always
 * paint `{children}` (required for Instant Navigation validation).
 */
export function RequireAuth() {
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    let cancelled = false;

    async function verify() {
      const session = await authClient.getSession();
      const user = session.data?.user;

      if (!user?.id || !user.roleId) {
        clearSession();
        if (!cancelled) {
          router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
        }
        return;
      }

      const local = getSessionUser();
      if (!local || local.id !== user.id || local.roleId !== user.roleId) {
        saveSession({
          id: user.id,
          fullName: user.name,
          email: user.email,
          roleId: user.roleId,
          roleName: local?.roleName ?? "",
        });
      }
    }

    void verify();
    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  return null;
}
