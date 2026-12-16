"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOutIcon } from "lucide-react";

import { GymNav } from "@/components/gym-nav";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { authClient } from "@/lib/auth-client";
import { clearSession } from "@/lib/auth-session";

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const router = useRouter();

  async function logout() {
    await authClient.signOut().catch(() => {});
    clearSession();
    router.push("/login");
    router.refresh();
  }

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader className="gap-0 border-b-0 p-0 px-4 pt-[15px] pb-[5px]">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              className="h-auto w-full justify-center p-0 hover:bg-transparent active:bg-transparent"
              render={<Link href="/dashboard" />}
            >
              <img
                src="/Alpha-Gym-02.png"
                alt="Alpha Gym"
                className="h-16 w-auto object-contain"
              />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="gap-0 px-3 py-4 font-sans">
        <GymNav />
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border px-3 py-4">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Logout"
              className="h-12 gap-3 rounded-lg px-3 text-[15px] font-medium"
              onClick={() => void logout()}
            >
              <LogOutIcon className="size-[18px]! shrink-0" />
              <span className="truncate">Logout</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}