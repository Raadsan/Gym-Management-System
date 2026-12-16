"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  BellIcon,
  ChevronDownIcon,
  LogOutIcon,
  SearchIcon,
} from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { clearSession, getSessionUser } from "@/lib/auth-session";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { SidebarTrigger } from "@/components/ui/sidebar";

export function DashboardTopbar() {
  const router = useRouter();
  const [name, setName] = React.useState("Admin");
  const [initials, setInitials] = React.useState("AD");

  React.useEffect(() => {
    const user = getSessionUser();
    if (!user) return;
    setName(user.fullName);
    const parts = user.fullName.trim().split(/\s+/).slice(0, 2);
    setInitials(parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "AD");
  }, []);

  async function logout() {
    await authClient.signOut().catch(() => {});
    clearSession();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 border-b border-[#E5E7EB] bg-white px-4 lg:px-6">
      <SidebarTrigger className="md:hidden" />
      <div className="relative hidden min-w-0 flex-1 sm:block">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#6B7280]" />
        <Input
          className="h-10 rounded-lg border-[#E5E7EB] bg-[#F9FAFB] pl-9 text-sm placeholder:text-[#9CA3AF]"
          placeholder="Search members, payments, or plans..."
        />
      </div>
      <div className="ml-auto flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="relative size-10 rounded-lg border-[#E5E7EB] bg-white"
          aria-label="Notifications"
        >
          <BellIcon className="size-4 text-[#111827]" />
          <span className="absolute top-2 right-2 size-2 rounded-full bg-[#EF4444]" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                className="h-10 gap-2 rounded-lg border-[#E5E7EB] bg-white px-2.5"
              />
            }
          >
            <Avatar className="size-7">
              <AvatarFallback className="bg-[#062175] text-xs text-white">
                {initials}
              </AvatarFallback>
            </Avatar>
            <span className="hidden text-sm font-medium text-[#111827] sm:inline">
              {name}
            </span>
            <ChevronDownIcon className="size-4 text-[#6B7280]" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem onClick={() => void logout()}>
              <LogOutIcon />
              Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}