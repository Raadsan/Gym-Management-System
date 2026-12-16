"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";
import { getSessionUser } from "@/lib/auth-session";

/** Fallback when middleware does not run (dev). Login is the first page. */
export default function Home() {
  const router = useRouter();

  useEffect(() => {
    async function go() {
      const local = getSessionUser();
      if (local?.roleId) {
        router.replace("/dashboard");
        return;
      }
      const session = await authClient.getSession();
      if (session.data?.user?.roleId) {
        router.replace("/dashboard");
        return;
      }
      router.replace("/login");
    }
    void go();
  }, [router]);

  return null;
}
